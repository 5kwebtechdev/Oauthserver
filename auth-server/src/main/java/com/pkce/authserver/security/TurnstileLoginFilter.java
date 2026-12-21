package com.pkce.authserver.security;

import com.pkce.authserver.service.SecurityEventService;
import com.pkce.authserver.service.SecurityEventType;
import com.pkce.authserver.service.TurnstileVerificationService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.util.Set;

/**
 * /login is handled entirely by Spring Security's own UsernamePasswordAuthenticationFilter,
 * not a controller this app owns, so there's nowhere to hook in a captcha check except a
 * filter placed just before it. Cloudflare's widget auto-injects a hidden
 * "cf-turnstile-response" field into whatever <form> it's rendered inside - see
 * LoginPageController - so this reads that same form field name.
 */
public class TurnstileLoginFilter extends OncePerRequestFilter {

    private final TurnstileVerificationService turnstileVerificationService;
    private final SecurityEventService securityEventService;

    public TurnstileLoginFilter(TurnstileVerificationService turnstileVerificationService,
                                 SecurityEventService securityEventService) {
        this.turnstileVerificationService = turnstileVerificationService;
        this.securityEventService = securityEventService;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        // Match only the hosted HTML form. API routes such as
        // /v1/auth/android-dev/login validate their own JSON captcha token and must not be
        // redirected to an HTML error page by this form-only filter.
        boolean isLoginSubmit = "POST".equalsIgnoreCase(request.getMethod())
                && "/login".equals(request.getServletPath());
        if (isLoginSubmit) {
            String token = request.getParameter("cf-turnstile-response");
            TurnstileVerificationService.VerificationResult result =
                    turnstileVerificationService.verifyDetailed(token, request.getRemoteAddr());
            if (!result.passed()) {
                securityEventService.record(SecurityEventType.CAPTCHA_FAILED,
                        request.getParameter("username"), request.getRemoteAddr(),
                        "/login form: " + result.outcome());
                // A specific reason (not just "1") so the login page can show a message that
                // actually matches what happened, instead of one generic "captcha failed" for
                // an expired token, a Cloudflare rejection and a connectivity timeout alike.
                // A bare relative Location header, not response.sendRedirect() - confirmed live
                // behind the dev gateway, sendRedirect() always converts a relative location to
                // an absolute one itself (per the Servlet spec) using whatever scheme/host this
                // app's own request object sees, which came back http even with
                // server.forward-headers-strategy=framework configured - see the identical fix
                // and its own longer explanation in LoginPageController.redirectToLoginPage.
                response.setStatus(HttpServletResponse.SC_FOUND);
                response.setHeader("Location", request.getContextPath() + loginPathFor(request) + "?error&captcha=" + captchaParam(result));
                return;
            }
        }
        filterChain.doFilter(request, response);
    }

    private static final Set<String> KNOWN_LOGIN_PATHS = Set.of("/login", "/apklogin", "/adminlogin");

    /**
     * The form's action is always directory-relative "login", which resolves to this same
     * server's /login regardless of whether the page shown was /login, /apklogin or
     * /adminlogin (see LoginPageController) - so a captcha failure here must not just
     * redirect back to a hardcoded "/login": that would silently drop the apk/admin branding
     * the user was actually looking at. LoginPageController's GET /login handler does have its
     * own saved-authorization-request-based recovery that can re-derive the right page, but
     * that depends on session state staying intact across the round trip; reading it straight
     * off the Referer this request actually arrived with is direct and doesn't depend on that.
     * Falls back to "/login" when the Referer is missing, foreign, or not one of the three
     * known login paths.
     */
    private static String loginPathFor(HttpServletRequest request) {
        String referer = request.getHeader("Referer");
        if (StringUtils.hasText(referer)) {
            try {
                String refererPath = URI.create(referer).getPath();
                if (refererPath != null) {
                    String contextPath = request.getContextPath();
                    if (StringUtils.hasText(contextPath) && refererPath.startsWith(contextPath)) {
                        refererPath = refererPath.substring(contextPath.length());
                    }
                    if (KNOWN_LOGIN_PATHS.contains(refererPath)) {
                        return refererPath;
                    }
                }
            } catch (IllegalArgumentException ignored) {
                // Malformed Referer - fall through to the default below.
            }
        }
        return "/login";
    }

    /** The ?captcha= value LoginPageController branches on to show a specific message. */
    private static String captchaParam(TurnstileVerificationService.VerificationResult result) {
        return switch (result.outcome()) {
            case EXPIRED_OR_DUPLICATE -> "expired";
            case MISSING_TOKEN -> "missing";
            case CONNECTIVITY_ERROR -> "network";
            // INVALID_TOKEN and anything unexpected fall back to the original generic value, so
            // an unrecognized outcome still shows a message rather than nothing.
            default -> "1";
        };
    }
}
