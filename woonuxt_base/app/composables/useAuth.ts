import { WOO_SESSION_KEY } from '#constants';
import type {
  ApiResponse,
  AuthResponse,
  CreateAccountInput,
  Customer,
  DownloadableItem,
  LoginClient,
  LoginSession,
  Order,
  RegisterCustomerInput,
  ResetPasswordEmailMutationVariables,
  ResetPasswordKeyMutationVariables,
  Viewer,
} from '#types/gql';

const EMPTY_CUSTOMER = { billing: {}, shipping: {} } as Customer;
const LOGIN_ERROR = 'There was an error logging in. Please try again.';
const OAUTH_LOGIN_ERROR =
  'Your credentials are correct, but there was an error logging in. This is most likely due to an SSL error. Please try again later. If the problem persists, please contact support.';
const AUTH_REQUEST_TIMEOUT_MS = 10000;

export type AuthStatus = 'idle' | 'loading' | 'anonymous' | 'authenticated' | 'error';

const authInitializations = new WeakMap<object, Promise<boolean>>();

export const useAuth = () => {
  const nuxtApp = useNuxtApp();
  const { refreshCart, updateCart } = useCart();
  const { clearAllCookies, getDomain, getErrorMessage, getSessionCookieOptions } = useHelpers();
  const { refreshAuthToken, clearAuthSession, setAuthSessionFromLogin } = useAuthTokens();
  const router = useRouter();
  const gql = useWooGraphQL();

  const customer = useState<Customer>('customer', () => ({ ...EMPTY_CUSTOMER }));
  const viewer = useState<Viewer | null>('viewer', () => null);
  const isPending = useState<boolean>('isPending', () => false);
  const pendingOperations = useState<number>('authPendingOperations', () => 0);
  const authStatus = useState<AuthStatus>('authStatus', () => 'idle');
  const orders = useState<Order[] | null>('orders', () => null);
  const downloads = useState<DownloadableItem[] | null>('downloads', () => null);
  const loginClients = useState<LoginClient[] | null>('loginClients', () => null);
  const returnUrl = useState<string | null>('loginReturnUrl', () => null);

  if (authStatus.value === 'idle') {
    const authTokenCookie = useCookie<string | null>('auth-token', getSessionCookieOptions());
    const refreshTokenCookie = useCookie<string | null>('auth-refresh-token', getSessionCookieOptions());
    authStatus.value = authTokenCookie.value || refreshTokenCookie.value ? 'loading' : 'anonymous';
  }

  const withPending = async <T>(action: () => Promise<T>): Promise<T> => {
    pendingOperations.value += 1;
    isPending.value = true;
    try {
      return await action();
    } finally {
      pendingOperations.value = Math.max(0, pendingOperations.value - 1);
      isPending.value = pendingOperations.value > 0;
    }
  };

  const authError = (error: unknown, fallback?: string): AuthResponse => ({
    success: false,
    error: getErrorMessage(error) || fallback,
  });

  const withAuthTimeout = async <T>(request: Promise<T>): Promise<T> => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Authentication request timed out.')), AUTH_REQUEST_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  };

  const setWooSession = (sessionToken?: string | null): void => {
    if (!sessionToken) return;

    useGqlHeaders({ [WOO_SESSION_KEY]: `Session ${sessionToken}` });
    const domain = import.meta.client ? getDomain(window.location.href) : '';
    useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions(domain || undefined)).value = sessionToken;
  };

  const clearWooSession = (): void => {
    useGqlHeaders({ [WOO_SESSION_KEY]: '' });
    if (!import.meta.client) return;

    useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions()).value = null;
    const domain = getDomain(window.location.href);
    if (domain) {
      useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions(domain)).value = null;
    }
  };

  const updateCustomer = (payload: Customer): void => {
    setWooSession(payload?.sessionToken);
    customer.value = payload;
  };

  const updateViewer = (payload: Viewer | null): void => {
    viewer.value = payload;
  };

  const resetAccountState = (): void => {
    returnUrl.value = null;
    orders.value = null;
    downloads.value = null;
    customer.value = { ...EMPTY_CUSTOMER };
    viewer.value = null;
  };

  const initializeAuth = async (force = false): Promise<boolean> => {
    if (authStatus.value === 'authenticated' && viewer.value) return true;
    if (!force && authStatus.value === 'anonymous') return false;

    const existing = authInitializations.get(nuxtApp);
    if (existing) return existing;

    const operation = nuxtApp
      .runWithContext(async () => {
        const authTokenCookie = useCookie<string | null>('auth-token', getSessionCookieOptions());
        const refreshTokenCookie = useCookie<string | null>('auth-refresh-token', getSessionCookieOptions());

        if (!authTokenCookie.value && !refreshTokenCookie.value) {
          updateViewer(null);
          authStatus.value = 'anonymous';
          return false;
        }

        authStatus.value = 'loading';
        try {
          const { getAuthTokenForRequest } = useAuthTokens();
          const token = await getAuthTokenForRequest();
          if (!token) {
            const canRetry = !!refreshTokenCookie.value;
            updateViewer(null);
            authStatus.value = canRetry ? 'error' : 'anonymous';
            return false;
          }

          const { viewer: authenticatedViewer } = await withAuthTimeout(gql.getViewer());
          if (!authenticatedViewer) {
            clearAuthSession();
            updateViewer(null);
            authStatus.value = 'anonymous';
            return false;
          }

          updateViewer(authenticatedViewer);
          authStatus.value = 'authenticated';
          return true;
        } catch {
          authStatus.value = 'error';
          return false;
        }
      })
      .finally(() => {
        if (authInitializations.get(nuxtApp) === operation) authInitializations.delete(nuxtApp);
      });

    authInitializations.set(nuxtApp, operation);
    return operation;
  };

  const applyLoginSession = async (payload?: LoginSession | null): Promise<boolean> => {
    if (!payload?.authToken) {
      authStatus.value = 'anonymous';
      return false;
    }

    authStatus.value = 'loading';
    setAuthSessionFromLogin(payload);
    if ('sessionToken' in payload) setWooSession(payload.sessionToken);

    try {
      const { viewer: authenticatedViewer } = await withAuthTimeout(gql.getViewer());
      if (!authenticatedViewer) {
        clearAuthSession();
        updateViewer(null);
        authStatus.value = 'anonymous';
        return false;
      }

      updateViewer(authenticatedViewer);
      authStatus.value = 'authenticated';
      void refreshCart();
    } catch (error: unknown) {
      authStatus.value = 'error';
      throw error;
    }

    return true;
  };

  const loadCustomerCollection = async <T>(
    query: () => Promise<{ customer?: any }>,
    getNodes: (customer: any) => T[] | null | undefined,
    assign: (nodes: T[]) => void,
    fallbackError: string,
  ): Promise<ApiResponse<T[]>> => {
    try {
      await refreshAuthToken();
      const { customer } = await query();
      if (!customer) return { success: false, error: fallbackError };

      const nodes = getNodes(customer) ?? [];
      assign(nodes);
      return { success: true, data: nodes };
    } catch (error: unknown) {
      return { success: false, error: getErrorMessage(error) };
    }
  };

  const navigateToLogin = (currentRoute?: string) => {
    const route = currentRoute || (import.meta.client ? window.location.pathname + window.location.search : '');
    if (route && route !== '/my-account') returnUrl.value = route;
    return navigateTo('/my-account');
  };

  const handlePostLoginRedirect = () => {
    if (returnUrl.value && returnUrl.value !== '/my-account') {
      const destination = returnUrl.value;
      returnUrl.value = null;
      try {
        const parsedDestination = new URL(destination, 'https://woonuxt.invalid');
        if (parsedDestination.origin !== 'https://woonuxt.invalid' || !destination.startsWith('/') || destination.startsWith('//')) return null;
      } catch {
        return null;
      }
      return navigateTo(destination);
    }
    return null;
  };

  const loginUser = (credentials: CreateAccountInput): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        const loggedIn = await applyLoginSession((await withAuthTimeout(gql.login(credentials))).login);
        if (!loggedIn) return { success: false, error: LOGIN_ERROR };
        const redirect = handlePostLoginRedirect();
        if (redirect && typeof redirect.then === 'function') {
          void redirect.catch((error: unknown) => console.error('Login redirect failed:', error));
        }
        return { success: true };
      } catch (error: unknown) {
        return authError(error, LOGIN_ERROR);
      }
    });

  const loginWithProvider = (state: string, code: string, provider: any): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        const loggedIn = await applyLoginSession((await withAuthTimeout(gql.loginWithProvider({ input: { oauthResponse: { state, code }, provider } }))).login);
        if (!loggedIn || viewer.value === null) return { success: false, error: OAUTH_LOGIN_ERROR };
        return { success: true };
      } catch (error: unknown) {
        return authError(error);
      }
    });

  const logoutUser = (): Promise<AuthResponse> =>
    withPending(async () => {
      const logoutResult = gql
        .Logout()
        .then(({ logout }) => (logout?.success ? undefined : 'There was an error logging out. Your session was cleared locally.'))
        .catch((error: unknown) => getErrorMessage(error));

      // Clear all auth/session state synchronously first so the UI updates immediately.
      clearAuthSession();
      clearWooSession();
      clearAllCookies();
      resetAccountState();
      authStatus.value = 'anonymous';
      updateCart(null);

      // Navigate now — don't wait for refreshCart() first. refreshCart() can take 1-2s
      // and applyCartSnapshot could restore viewer state if a stale cookie survived.
      await router.push(router.currentRoute.value.path === '/my-account' ? '/my-account' : '/');

      // Fire-and-forget: get a fresh anonymous guest cart/session in the background.
      void refreshCart().catch(() => {});

      const errorMsg = await logoutResult;
      return errorMsg ? { success: false, error: errorMsg } : { success: true };
    });

  const registerUser = (userInfo: RegisterCustomerInput): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        await gql.registerCustomer({ input: userInfo });
        return { success: true };
      } catch (error: unknown) {
        return authError(error);
      }
    });

  const sendResetPasswordEmail = ({ username }: ResetPasswordEmailMutationVariables): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        const { sendPasswordResetEmail } = await gql.ResetPasswordEmail({ username });
        return sendPasswordResetEmail?.success
          ? { success: true }
          : { success: false, error: 'There was an error sending the reset password email. Please try again later.' };
      } catch (error: unknown) {
        return authError(error);
      }
    });

  const resetPasswordWithKey = ({ key, login, password }: ResetPasswordKeyMutationVariables): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        const { resetUserPassword } = await gql.ResetPasswordKey({ key, login, password });
        return resetUserPassword?.user?.id
          ? { success: true }
          : { success: false, error: 'There was an error resetting the password. Please try again later.' };
      } catch (error: unknown) {
        return authError(error);
      }
    });

  const getOrders = (): Promise<ApiResponse<Order[]>> =>
    loadCustomerCollection(
      () => gql.getOrders(),
      (customer) => customer.orders?.nodes,
      (nodes) => {
        orders.value = nodes;
      },
      'There was an error getting your orders. Please try again later.',
    );

  const getDownloads = (): Promise<ApiResponse<DownloadableItem[]>> =>
    loadCustomerCollection(
      () => gql.getDownloads(),
      (customer) => customer.downloadableItems?.nodes,
      (nodes) => {
        downloads.value = nodes;
      },
      'There was an error getting your downloads. Please try again later.',
    );

  const updateLoginClients = (payload: LoginClient[]): void => {
    loginClients.value = payload;
  };

  const avatar = computed(() => viewer.value?.avatar?.url ?? null);

  return {
    viewer,
    customer,
    isPending,
    authStatus,
    orders,
    downloads,
    avatar,
    loginUser,
    initializeAuth,
    loginClients,
    loginWithProvider,
    updateCustomer,
    updateViewer,
    logoutUser,
    registerUser,
    sendResetPasswordEmail,
    resetPasswordWithKey,
    getOrders,
    getDownloads,
    updateLoginClients,
    navigateToLogin,
    handlePostLoginRedirect,
  };
};
