package com.pkce.authserver.security;

import com.pkce.authserver.service.SecurityEventService;
import com.pkce.authserver.service.SecurityEventType;
import com.pkce.authserver.service.TurnstileVerificationService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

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
                response.sendRedirect(request.getContextPath() + "/login?error&captcha=" + captchaParam(result));
                return;
            }
        }
        filterChain.doFilter(request, response);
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
