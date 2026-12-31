import { WOO_SESSION_KEY } from '#constants';
import type { LoginSession } from '#types/gql';
import type { Ref } from 'vue';

const REFRESH_TOKEN_COOKIE = 'auth-refresh-token';
const AUTH_TOKEN_COOKIE = 'auth-token';
const LEGACY_GQL_TOKEN_COOKIE = 'gql:default';
const REFRESH_BUFFER_SECONDS = 60;
const REFRESH_REQUEST_TIMEOUT_MS = 5000;

const authTokenRefreshes = new WeakMap<object, { revision: number; promise: Promise<boolean> }>();
const authCookiesByApp = new WeakMap<object, { authTokenCookie: Ref<string | null>; refreshToken: Ref<string | null>; legacyGqlToken: Ref<string | null> }>();

const parseJwtExpiry = (token?: string | null): number => {
  if (!token) return 0;

  try {
    const [, payload] = token.split('.');
    if (!payload) return 0;
    const normalized = payload.replaceAll('-', '+').replaceAll('_', '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const decoded = import.meta.client ? JSON.parse(window.atob(padded)) : JSON.parse(Buffer.from(padded, 'base64').toString('utf-8'));
    return typeof decoded?.exp === 'number' ? decoded.exp : 0;
  } catch {
    return 0;
  }
};

export const useAuthTokens = () => {
  const nuxtApp = useNuxtApp();
  const { getDomain, getSessionCookieOptions } = useHelpers();
  const runtimeConfig = useRuntimeConfig();
  const sessionRevision = useState<number>('woonuxt:sessionRevision', () => 0);
  const authToken = useState<string | null>('authToken', () => null);
  // useCookie creates independent refs. Share them within this Nuxt app so a
  // request using an older composable instance cannot restore cleared tokens.
  let cookies = authCookiesByApp.get(nuxtApp);
  if (!cookies) {
    cookies = {
      authTokenCookie: useCookie<string | null>(AUTH_TOKEN_COOKIE, getSessionCookieOptions()),
      refreshToken: useCookie<string | null>(REFRESH_TOKEN_COOKIE, getSessionCookieOptions()),
      legacyGqlToken: useCookie<string | null>(LEGACY_GQL_TOKEN_COOKIE, getSessionCookieOptions()),
    };
    authCookiesByApp.set(nuxtApp, cookies);
  }
  const { authTokenCookie, refreshToken, legacyGqlToken } = cookies;

  const now = () => Math.floor(Date.now() / 1000);

  const liveToken = () => {
    const token = authToken.value || authTokenCookie.value;
    if (token && parseJwtExpiry(token) > now()) return token;
    if (authToken.value || authTokenCookie.value) setActiveAuthToken(null);
    return null;
  };

  const reusableToken = () => {
    const token = liveToken();
    return token && parseJwtExpiry(token) > now() + REFRESH_BUFFER_SECONDS ? token : null;
  };

  const setActiveAuthToken = (token: string | null): void => {
    authToken.value = token;
    authTokenCookie.value = token;
    legacyGqlToken.value = null;
    // Re-enter the Nuxt context in case this runs after an `await` (e.g. inside refreshAuthToken's
    // async continuation), where the ambient Nuxt instance may otherwise be lost. See NUXT_E1001.
    void nuxtApp.runWithContext(() => {
      useGqlToken({ token, config: { name: 'Authorization', type: 'Bearer' } });
      if (!token) useGqlHeaders({ Authorization: '' });
    });
  };

  const clearActiveAuthToken = (): void => {
    setActiveAuthToken(null);
  };

  const clearAuthSession = (): void => {
    sessionRevision.value += 1;
    clearActiveAuthToken();
    refreshToken.value = null;
  };

  const setAuthSessionFromLogin = (payload?: LoginSession | null): void => {
    if (!payload?.authToken) return;
    sessionRevision.value += 1;
    refreshToken.value = payload.refreshToken ?? null;
    setActiveAuthToken(payload.authToken);
  };

  const requestRefreshedAuthToken = async (refreshTokenValue: string): Promise<string | null> => {
    const defaultClient = runtimeConfig.public?.['graphql-client']?.clients?.default;
    const endpoint = typeof defaultClient === 'string' ? defaultClient : defaultClient?.host;
    if (!endpoint) throw new Error('GraphQL endpoint is not configured.');

    const wooSession = import.meta.client
      ? useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions(getDomain(window.location.href))).value ||
        useCookie<string | null>(WOO_SESSION_KEY, getSessionCookieOptions()).value
      : null;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REFRESH_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        mode: 'cors',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/graphql-response+json, application/json',
          ...(wooSession ? { [WOO_SESSION_KEY]: `Session ${wooSession}` } : {}),
        },
        body: JSON.stringify({
          query: `mutation refreshToken($token: String!) {
            refreshToken(input: { refreshToken: $token }) {
              authToken
              success
            }
          }`,
          variables: { token: refreshTokenValue },
          operationName: 'refreshToken',
        }),
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) return null;
        throw new Error(`Refresh token request failed with status ${response.status}`);
      }

      const body = await response.json();
      const result = body?.data?.refreshToken;
      if (result?.success === false) return null;
      if (result?.success === true && typeof result.authToken === 'string') return result.authToken;
      throw new Error('Refresh token response was malformed');
    } finally {
      clearTimeout(timeout);
    }
  };

  const refreshAuthToken = async (force = false): Promise<boolean> => {
    const revision = sessionRevision.value;
    const refreshInFlight = authTokenRefreshes.get(nuxtApp);
    if (refreshInFlight?.revision === revision) return refreshInFlight.promise;
    if (!refreshToken.value) {
      if (!liveToken()) clearActiveAuthToken();
      return false;
    }
    if (!force && reusableToken()) return true;

    const refreshTokenAtStart = refreshToken.value;
    const operation = (async () => {
      try {
        const token = await requestRefreshedAuthToken(refreshTokenAtStart);
        if (sessionRevision.value !== revision || refreshToken.value !== refreshTokenAtStart) return false;
        if (!token) {
          if (!liveToken()) clearAuthSession();
          return false;
        }

        setActiveAuthToken(token);
        return true;
      } catch {
        if (sessionRevision.value !== revision || refreshToken.value !== refreshTokenAtStart) return false;
        if (!liveToken()) clearActiveAuthToken();
        return false;
      } finally {
        if (authTokenRefreshes.get(nuxtApp)?.revision === revision) authTokenRefreshes.delete(nuxtApp);
      }
    })();

    authTokenRefreshes.set(nuxtApp, { revision, promise: operation });
    return operation;
  };

  const getAuthTokenForRequest = async (): Promise<string | null> => {
    legacyGqlToken.value = null;

    const token = reusableToken();
    if (token) {
      setActiveAuthToken(token);
      return token;
    }

    const refreshed = await refreshAuthToken();
    return refreshed ? authToken.value : liveToken();
  };

  if (authToken.value || authTokenCookie.value) {
    const token = liveToken();
    if (token) setActiveAuthToken(token);
    else clearActiveAuthToken();
  } else {
    legacyGqlToken.value = null;
  }

  return {
    hasAuthCredentials: () => !!(authTokenCookie.value || refreshToken.value),
    refreshAuthToken,
    getAuthTokenForRequest,
    clearActiveAuthToken,
    clearAuthSession,
    setAuthSessionFromLogin,
  };
};
