package com.pkce.authserver.security;

import com.pkce.authserver.service.LastActiveTrackingService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.oauth2.core.OAuth2Token;
import org.springframework.security.oauth2.server.authorization.OAuth2TokenType;
import org.springframework.security.oauth2.server.authorization.token.OAuth2TokenContext;
import org.springframework.security.oauth2.server.authorization.token.OAuth2TokenGenerator;

/**
 * Wraps the real token generator so every access or refresh token this server actually hands out
 * - through /oauth2/token (authorization_code or refresh_token grant) and through
 * TokenIssuanceService's direct post-registration issuance, since both call the same
 * OAuth2TokenGenerator bean - touches the user's last_active_time. Only fires once the delegate has
 * produced a real token: a null/failed generation (e.g. an access token request SPA retries) must
 * not be mistaken for the user being active.
 */
@RequiredArgsConstructor
public class LastActiveTrackingTokenGenerator implements OAuth2TokenGenerator<OAuth2Token> {

    private final OAuth2TokenGenerator<OAuth2Token> delegate;
    private final LastActiveTrackingService lastActiveTrackingService;

    @Override
    public OAuth2Token generate(OAuth2TokenContext context) {
        OAuth2Token token = delegate.generate(context);
        if (token != null && isAccessOrRefresh(context.getTokenType())) {
            lastActiveTrackingService.touch(context.getPrincipal().getName());
        }
        return token;
    }

    private static boolean isAccessOrRefresh(OAuth2TokenType tokenType) {
        return OAuth2TokenType.ACCESS_TOKEN.equals(tokenType) || OAuth2TokenType.REFRESH_TOKEN.equals(tokenType);
    }
}
