package com.pkce.authserver.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.oauth2.server.authorization.context.AuthorizationServerContext;
import org.springframework.security.oauth2.server.authorization.context.AuthorizationServerContextHolder;
import org.springframework.security.oauth2.server.authorization.settings.AuthorizationServerSettings;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Spring Authorization Server's own AuthorizationServerContextFilter populates
 * AuthorizationServerContextHolder with a single, fixed issuer (from the AuthorizationServerSettings
 * bean) before any endpoint handler - including the OIDC discovery endpoint and the token
 * generator - ever runs. That filter runs earlier in this same chain than anything this class
 * adds, so by the time this filter executes the context already exists; this just swaps its
 * issuer for the one HostAwareIssuerResolver picks for the request's actual domain, leaving the
 * rest of the settings (endpoint paths, etc.) untouched. Registered in
 * AuthorizationServerConfig on the same anchor CrossClientAccountSwitchFilter already uses,
 * which also depends on running after the authorization server's own context filter.
 */
public final class IssuerOverrideFilter extends OncePerRequestFilter {

    private final HostAwareIssuerResolver issuerResolver;

    public IssuerOverrideFilter(HostAwareIssuerResolver issuerResolver) {
        this.issuerResolver = issuerResolver;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        AuthorizationServerContext original = AuthorizationServerContextHolder.getContext();
        if (original != null) {
            String resolvedIssuer = issuerResolver.resolve(request);
            if (!resolvedIssuer.equals(original.getIssuer())) {
                AuthorizationServerContextHolder.setContext(new ResolvedIssuerContext(resolvedIssuer, original));
            }
        }
        filterChain.doFilter(request, response);
    }

    private record ResolvedIssuerContext(String issuer, AuthorizationServerContext delegate)
            implements AuthorizationServerContext {

        @Override
        public String getIssuer() {
            return issuer;
        }

        @Override
        public AuthorizationServerSettings getAuthorizationServerSettings() {
            return delegate.getAuthorizationServerSettings();
        }
    }
}
