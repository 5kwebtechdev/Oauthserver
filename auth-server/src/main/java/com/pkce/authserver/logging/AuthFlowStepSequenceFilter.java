package com.pkce.authserver.logging;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Starts every request's AuthFlowStepLogger numbering at 1, and clears it again afterwards so a
 * pooled Tomcat worker thread reused for an unrelated later request never carries over a stale
 * count. Registered for every request (Spring Boot auto-registers any Filter bean for /*) since
 * the step logger is used from several unrelated endpoints (form login, Android native login,
 * /oauth2/authorize, /oauth2/token, logout) that each start their own fresh attempt.
 *
 * @Order(HIGHEST_PRECEDENCE) is required, not decorative: without it Spring Boot registers a
 * plain filter bean at the default (lowest) container precedence, which runs AFTER Spring
 * Security's own filter chain (registered at order -100) - by which point every credential-check
 * and auth-code step for that request has already logged with no sequence set yet, so every line
 * printed plain "STEP" instead of "STEP 1", "STEP 2", ... (confirmed live in prod). This filter
 * must run before Spring Security's filter so the reset happens first.
 */
@Component
@RequiredArgsConstructor
@Order(Ordered.HIGHEST_PRECEDENCE)
public class AuthFlowStepSequenceFilter extends OncePerRequestFilter {

    private final AuthFlowStepLogger stepLogger;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        stepLogger.resetSequence();
        try {
            filterChain.doFilter(request, response);
        } finally {
            stepLogger.clearSequence();
        }
    }
}
