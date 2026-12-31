import { toast } from 'vue-sonner';
import { WOO_SESSION_KEY } from '#constants';
import type { LoginProviderEnum } from '#gql/default';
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

export enum AuthStatus {
  Loading = 'loading',
  Anonymous = 'anonymous',
  Authenticated = 'authenticated',
  Error = 'error',
}

const authInitializations = new WeakMap<object, { revision: number; promise: Promise<boolean> }>();

export const useAuth = () => {
  const nuxtApp = useNuxtApp();
  const { refreshCart, updateCart } = useCart();
  const { clearAllCookies, getDomain, getErrorMessage, getNoticeMessage, getSessionCookieOptions } = useHelpers();
  const { refreshAuthToken, clearAuthSession, setAuthSessionFromLogin } = useAuthTokens();
  const router = useRouter();
  const gql = useWooGraphQL();

  const customer = useState<Customer>('customer', () => ({ ...EMPTY_CUSTOMER }));
  const viewer = useState<Viewer | null>('viewer', () => null);
  const sessionRevision = useState<number>('woonuxt:sessionRevision', () => 0);
  const isPending = useState<boolean>('isPending', () => false);
  const pendingOperations = useState<number>('authPendingOperations', () => 0);
  const authStatus = useState<AuthStatus>('authStatus', () => {
    const authToken = useCookie<string | null>('auth-token', getSessionCookieOptions());
    const refreshToken = useCookie<string | null>('auth-refresh-token', getSessionCookieOptions());
    return authToken.value || refreshToken.value ? AuthStatus.Loading : AuthStatus.Anonymous;
  });
  const orders = useState<Order[] | null>('orders', () => null);
  const downloads = useState<DownloadableItem[] | null>('downloads', () => null);
  const loginClients = useState<LoginClient[] | null>('loginClients', () => null);
  const returnUrl = useState<string | null>('loginReturnUrl', () => null);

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
    error: getNoticeMessage(error, fallback || nuxtApp.$i18n.t('error.general')),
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
    if (authStatus.value === AuthStatus.Authenticated && viewer.value) return true;
    if (!force && authStatus.value === AuthStatus.Anonymous) return false;

    const revision = sessionRevision.value;
    const existing = authInitializations.get(nuxtApp);
    if (existing?.revision === revision) return existing.promise;

    const operation = nuxtApp
      .runWithContext(async () => {
        const authTokenCookie = useCookie<string | null>('auth-token', getSessionCookieOptions());
        const refreshTokenCookie = useCookie<string | null>('auth-refresh-token', getSessionCookieOptions());

        if (!authTokenCookie.value && !refreshTokenCookie.value) {
          updateViewer(null);
          authStatus.value = AuthStatus.Anonymous;
          return false;
        }

        authStatus.value = AuthStatus.Loading;
        try {
          const { getAuthTokenForRequest, hasAuthCredentials } = useAuthTokens();
          const token = await getAuthTokenForRequest();
          if (revision !== sessionRevision.value) {
            if (!hasAuthCredentials() && authStatus.value === AuthStatus.Loading) authStatus.value = AuthStatus.Anonymous;
            return false;
          }
          if (!token) {
            const canRetry = !!refreshTokenCookie.value;
            updateViewer(null);
            authStatus.value = canRetry ? AuthStatus.Error : AuthStatus.Anonymous;
            return false;
          }

          const { viewer: authenticatedViewer } = await withAuthTimeout(gql.getViewer());
          if (revision !== sessionRevision.value) return false;
          if (!authenticatedViewer) {
            clearAuthSession();
            updateViewer(null);
            authStatus.value = AuthStatus.Anonymous;
            return false;
          }

          updateViewer(authenticatedViewer);
          authStatus.value = AuthStatus.Authenticated;
          return true;
        } catch (error: unknown) {
          if (revision !== sessionRevision.value) return false;
          console.error('Unable to restore authentication:', error);
          authStatus.value = AuthStatus.Error;
          return false;
        }
      })
      .finally(() => {
        if (authInitializations.get(nuxtApp)?.promise === operation) authInitializations.delete(nuxtApp);
      });

    authInitializations.set(nuxtApp, { revision, promise: operation });
    return operation;
  };

  const applyLoginSession = async (payload?: LoginSession | null): Promise<boolean> => {
    if (!payload?.authToken) {
      authStatus.value = AuthStatus.Anonymous;
      return false;
    }

    setAuthSessionFromLogin(payload);
    const revision = sessionRevision.value;
    if ('sessionToken' in payload) setWooSession(payload.sessionToken);

    try {
      const { viewer: authenticatedViewer } = await withAuthTimeout(gql.getViewer());
      if (revision !== sessionRevision.value) return false;
      if (!authenticatedViewer) {
        clearAuthSession();
        updateViewer(null);
        authStatus.value = AuthStatus.Anonymous;
        return false;
      }

      updateViewer(authenticatedViewer);
      authStatus.value = AuthStatus.Authenticated;
      void refreshCart();
    } catch (error: unknown) {
      if (revision === sessionRevision.value) authStatus.value = AuthStatus.Error;
      throw error;
    }

    return true;
  };

  const loadCustomerCollection = async <T>(
    query: () => Promise<T[] | null | undefined>,
    assign: (nodes: T[]) => void,
    fallbackError: string,
  ): Promise<ApiResponse<T[]>> => {
    try {
      await refreshAuthToken();
      const nodes = await query();
      if (nodes) {
        assign(nodes);
        return { success: true, data: nodes };
      }
    } catch (error) {
      getErrorMessage(error);
    }
    if (import.meta.client) toast.error(fallbackError);
    return { success: false, error: fallbackError };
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
      return navigateTo(destination);
    }
    return null;
  };

  const loginUser = (credentials: CreateAccountInput): Promise<AuthResponse> =>
    withPending(async () => {
      const revision = sessionRevision.value;
      try {
        const { login } = await withAuthTimeout(gql.login(credentials));
        if (revision !== sessionRevision.value) return { success: false, error: LOGIN_ERROR };
        const loggedIn = await applyLoginSession(login);
        if (!loggedIn) return { success: false, error: LOGIN_ERROR };
        const redirect = handlePostLoginRedirect();
        if (redirect && typeof redirect.then === 'function') {
          void redirect.catch((error: unknown) => console.error('Login redirect failed:', error));
        }
        return { success: true };
      } catch (error: unknown) {
        if (getErrorMessage(error)?.toLowerCase().includes('already logged in')) {
          try {
            const { viewer: authenticatedViewer } = await withAuthTimeout(gql.getViewer());
            if (authenticatedViewer) {
              updateViewer(authenticatedViewer);
              authStatus.value = AuthStatus.Authenticated;
              void refreshCart();
            }
            if (viewer.value) {
              const redirect = handlePostLoginRedirect();
              if (redirect && typeof redirect.then === 'function') {
                void redirect.catch((redirectError: unknown) => console.error('Login redirect failed:', redirectError));
              }
              return { success: true };
            }
          } catch {
            // Fall through to the normal login error.
          }
        }
        return authError(error, LOGIN_ERROR);
      }
    });

  const loginWithProvider = (state: string, code: string, provider: LoginProviderEnum): Promise<AuthResponse> =>
    withPending(async () => {
      const revision = sessionRevision.value;
      try {
        const { login } = await withAuthTimeout(gql.loginWithProvider({ input: { oauthResponse: { state, code }, provider } }));
        if (revision !== sessionRevision.value) return { success: false, error: OAUTH_LOGIN_ERROR };
        const loggedIn = await applyLoginSession(login);
        if (!loggedIn || viewer.value === null) return { success: false, error: OAUTH_LOGIN_ERROR };
        return { success: true };
      } catch (error: unknown) {
        return authError(error);
      }
    });

  const logoutUser = (): Promise<AuthResponse> =>
    withPending(async () => {
      let loggedOut = false;
      try {
        const { logout } = await withAuthTimeout(gql.Logout());
        loggedOut = logout?.success === true;
      } catch (error: unknown) {
        getErrorMessage(error);
      }

      // Clear all auth/session state synchronously first so the UI updates immediately.
      clearAuthSession();
      clearWooSession();
      clearAllCookies();
      resetAccountState();
      authStatus.value = AuthStatus.Anonymous;
      updateCart(null);

      // Navigate now — don't wait for refreshCart() first. refreshCart() can take 1-2s
      // and applyCartSnapshot could restore viewer state if a stale cookie survived.
      await router.push(router.currentRoute.value.path.replace(/\/$/, '') === '/my-account' ? '/my-account' : '/');

      // Fire-and-forget: get a fresh anonymous guest cart/session in the background.
      void refreshCart().catch(() => {});

      if (!loggedOut) {
        const error = nuxtApp.$i18n.t('account.logoutUnconfirmed');
        toast.warning(error);
        return { success: false, error };
      }
      toast.success(nuxtApp.$i18n.t('account.logoutSuccess'));
      return { success: true };
    });

  const registerUser = (userInfo: RegisterCustomerInput): Promise<AuthResponse> =>
    withPending(async () => {
      try {
        const { registerCustomer } = await gql.registerCustomer({ input: userInfo });
        return { success: !!registerCustomer?.customer };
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
      async () => {
        const { customer } = await gql.getOrders();
        return customer ? (customer.orders?.nodes ?? []) : null;
      },
      (nodes) => {
        orders.value = nodes;
      },
      'There was an error getting your orders. Please try again later.',
    );

  const getDownloads = (): Promise<ApiResponse<DownloadableItem[]>> =>
    loadCustomerCollection(
      async () => {
        const { customer } = await gql.getDownloads();
        return customer ? (customer.downloadableItems?.nodes ?? []) : null;
      },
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
