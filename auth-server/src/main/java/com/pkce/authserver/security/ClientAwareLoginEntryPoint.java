package com.pkce.authserver.security;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.savedrequest.HttpSessionRequestCache;
import org.springframework.security.web.savedrequest.RequestCache;

import java.io.IOException;

/**
 * Sends an unauthenticated /oauth2/authorize request straight to its client's branded login
 * page, instead of the plain LoginUrlAuthenticationEntryPoint("/login") always used first and
 * then immediately 302ed again by LoginPageController once it reads the saved request's
 * client_id. Same information (the request's own client_id param), used one hop earlier -
 * LoginPageController's redirect-from-/login logic is untouched and still runs for every other
 * path that reaches /login directly (e.g. a bookmarked link, or no pending authorization at
 * all), so this only removes the extra round trip for the common case of clicking Login from
 * a client's own frontend.
 */
@Slf4j
public final class ClientAwareLoginEntryPoint implements AuthenticationEntryPoint {

    private final String apkDevClientId;
    private final String androidDevClientId;
    private final String adminClientId;
    private final String adminDevClientId;
    private final RequestCache requestCache = new HttpSessionRequestCache();

    public ClientAwareLoginEntryPoint(String apkDevClientId, String adminClientId, String adminDevClientId) {
        this(apkDevClientId, "", adminClientId, adminDevClientId);
    }

    public ClientAwareLoginEntryPoint(String apkDevClientId, String androidDevClientId,
                                      String adminClientId, String adminDevClientId) {
        this.apkDevClientId = normalize(apkDevClientId);
        this.androidDevClientId = normalize(androidDevClientId);
        this.adminClientId = normalize(adminClientId);
        this.adminDevClientId = normalize(adminDevClientId);
    }

    @Override
    public void commence(HttpServletRequest request, HttpServletResponse response,
                          AuthenticationException authException) throws IOException, ServletException {
        String clientId = request.getParameter("client_id");
        String loginPath = "/login";
        if ((!apkDevClientId.isBlank() && apkDevClientId.equals(clientId))
                || (!androidDevClientId.isBlank() && androidDevClientId.equals(clientId))) {
            loginPath = "/apklogin";
        } else if ((!adminClientId.isBlank() && adminClientId.equals(clientId))
                || (!adminDevClientId.isBlank() && adminDevClientId.equals(clientId))) {
            loginPath = "/adminlogin";
        }
        // Proves (don't just suspect) the "goes back to the login page after signup" report:
        // an authorize request with no existing authenticated session always lands here, no
        // matter why the session is missing - a genuine first sign-in, OR the native app's
        // post-registration auto-login skipping the cookie-based shortcut and starting a brand
        // new, unauthenticated authorize flow (see PkceAuthService.loginAfterRegistration's
        // nativeDev branch in the FE repo). redirectUri/state identify which app screen sent
        // the user here; authException.getMessage() is Spring Security's own reason, never a
        // credential or token.
        log.info("[oauth-authorize][no-session] redirecting unauthenticated authorize request to '{}': "
                + "clientId='{}' redirectUri='{}' state='{}' reason='{}'",
                loginPath, clientId, request.getParameter("redirect_uri"), request.getParameter("state"),
                authException == null ? "n/a" : authException.getMessage());
        requestCache.saveRequest(request, response);
        // A bare relative Location header, not response.sendRedirect() - confirmed live behind
        // the dev gateway, sendRedirect() always converts a relative location to an absolute
        // one itself (per the Servlet spec) using whatever scheme/host this app's own request
        // object sees, which came back http even with server.forward-headers-strategy=framework
        // configured - see the identical fix and its longer explanation in
        // LoginPageController.redirectToLoginPage.
        response.setStatus(HttpServletResponse.SC_FOUND);
        response.setHeader("Location", response.encodeRedirectURL(request.getContextPath() + loginPath));
    }

    private static String normalize(String value) {
        return value == null ? "" : value.trim();
    }
}
