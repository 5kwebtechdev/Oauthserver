package com.pkce.authserver.logging;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Starts every request's AuthFlowStepLogger numbering at 1, and clears it again afterwards so a
 * pooled Tomcat worker thread reused for an unrelated later request never carries over a stale
 * count. Registered for every request (Spring Boot auto-registers any Filter bean for /*) since
 * the step logger is used from several unrelated endpoints (form login, Android native login,
 * /oauth2/authorize, /oauth2/token, logout) that each start their own fresh attempt.
 */
@Component
@RequiredArgsConstructor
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
