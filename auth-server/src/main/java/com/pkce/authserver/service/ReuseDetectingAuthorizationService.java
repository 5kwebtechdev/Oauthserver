package com.pkce.authserver.service;

import com.pkce.authserver.logging.AuthClientClassifier;
import com.pkce.authserver.logging.AuthFlowStepLogger;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.OAuth2RefreshToken;
import org.springframework.security.oauth2.server.authorization.OAuth2Authorization;
import org.springframework.security.oauth2.server.authorization.OAuth2AuthorizationCode;
import org.springframework.security.oauth2.server.authorization.OAuth2AuthorizationService;
import org.springframework.security.oauth2.server.authorization.OAuth2TokenType;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClientRepository;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/**
 * Decorates the JDBC-backed OAuth2AuthorizationService with refresh-token reuse
 * detection. Spring Authorization Server rotates the refresh_token_value column on
 * every refresh grant, so a replayed (already-superseded) refresh token simply fails
 * to match on lookup ("invalid_grant") - it does not, by itself, revoke the still-active
 * rotated chain. If an attacker captured an old refresh token, that is a signal of
 * compromise: this decorator records every superseded token's hash, and if one is ever
 * presented again, revokes the *current* authorization too (not just rejecting the stale
 * token), forcing the legitimate user to re-authenticate.
 */
@Slf4j
public class ReuseDetectingAuthorizationService implements OAuth2AuthorizationService {

    private final OAuth2AuthorizationService delegate;
    private final JdbcTemplate jdbcTemplate;
    private final RegisteredClientRepository registeredClientRepository;
    private final AuthClientClassifier clientClassifier;
    private final AuthFlowStepLogger stepLogger;

    public ReuseDetectingAuthorizationService(OAuth2AuthorizationService delegate, JdbcTemplate jdbcTemplate,
                                               RegisteredClientRepository registeredClientRepository,
                                               AuthClientClassifier clientClassifier,
                                               AuthFlowStepLogger stepLogger) {
        this.delegate = delegate;
        this.jdbcTemplate = jdbcTemplate;
        this.registeredClientRepository = registeredClientRepository;
        this.clientClassifier = clientClassifier;
        this.stepLogger = stepLogger;
    }

    @Override
    public void save(OAuth2Authorization authorization) {
        OAuth2Authorization existing = delegate.findById(authorization.getId());
        recordSupersededRefreshTokenIfRotating(authorization, existing);
        logSaveStep(authorization, existing);
        delegate.save(authorization);
    }

    @Override
    public void remove(OAuth2Authorization authorization) {
        logStep(authorization, "AUTHORIZATION REVOKED", "REVOKED", null, false);
        delegate.remove(authorization);
    }

    @Override
    public OAuth2Authorization findById(String id) {
        return delegate.findById(id);
    }

    @Override
    public OAuth2Authorization findByToken(String token, OAuth2TokenType tokenType) {
        boolean checkHistory = tokenType == null || OAuth2TokenType.REFRESH_TOKEN.equals(tokenType);
        if (checkHistory) {
            String authorizationId = findAuthorizationIdForSupersededToken(token);
            if (authorizationId != null) {
                log.warn("Refresh token reuse detected for authorization {} - revoking authorization chain", authorizationId);
                OAuth2Authorization compromised = delegate.findById(authorizationId);
                if (compromised != null) {
                    delegate.remove(compromised);
                }
                return null;
            }
        }
        return delegate.findByToken(token, tokenType);
    }

    private void recordSupersededRefreshTokenIfRotating(OAuth2Authorization incoming, OAuth2Authorization existing) {
        if (existing == null) {
            return;
        }
        String oldValue = tokenValue(existing);
        String newValue = tokenValue(incoming);
        if (oldValue == null || oldValue.equals(newValue)) {
            return;
        }
        try {
            jdbcTemplate.update(
                    "INSERT INTO refresh_token_history (authorization_id, token_hash) VALUES (?, ?)",
                    existing.getId(), sha256(oldValue));
        } catch (DuplicateKeyException ignored) {
            // already recorded - safe to ignore
        }
    }

    /**
     * Every step of the authorization-code/token lifecycle passes through this one save() call,
     * for every client (web, Android native, admin) and every grant - so this is the single place
     * that can log the whole flow step by step: code issued, then exchanged for access+refresh
     * tokens, then refreshed on each later call.
     */
    private void logSaveStep(OAuth2Authorization incoming, OAuth2Authorization existing) {
        boolean hadAccessToken = existing != null && existing.getAccessToken() != null;
        boolean hasAccessToken = incoming.getAccessToken() != null;
        boolean hadRefreshToken = existing != null && existing.getRefreshToken() != null;
        String oldRefreshValue = existing == null ? null : tokenValue(existing);
        String newRefreshValue = tokenValue(incoming);

        String step;
        String result;
        String detail = null;
        boolean general = false;
        if (existing == null && incoming.getToken(OAuth2AuthorizationCode.class) != null && !hasAccessToken) {
            step = "AUTHORIZATION CODE ISSUED";
            result = "SUCCESS";
            detail = "code=" + authCodePrefix(incoming);
        } else if (!hadAccessToken && hasAccessToken) {
            step = "AUTHORIZATION CODE EXCHANGED FOR ACCESS + REFRESH TOKEN";
            result = "SUCCESS";
            // Matches the "code=..." printed on AUTHORIZATION CODE ISSUED for this same login -
            // same authorization id, so the code token is still the one issued earlier.
            detail = "code=" + authCodePrefix(incoming);
        } else if (hadRefreshToken && oldRefreshValue != null && !oldRefreshValue.equals(newRefreshValue)) {
            // Not part of a discrete login attempt - the app silently refreshes in the
            // background on its own later request, with no "login" around it on this request.
            step = "ACCESS TOKEN REFRESHED (refresh token rotated)";
            result = "SUCCESS";
            general = true;
        } else {
            step = "AUTHORIZATION SAVED";
            result = "UPDATED";
        }

        logStep(incoming, step, result, detail, general);
    }

    /** First 7 characters of the authorization code, just enough to eyeball-match two log lines. */
    private static String authCodePrefix(OAuth2Authorization authorization) {
        var codeToken = authorization.getToken(OAuth2AuthorizationCode.class);
        if (codeToken == null) {
            return "(none)";
        }
        String value = codeToken.getToken().getTokenValue();
        return value.length() <= 7 ? value : value.substring(0, 7) + "...";
    }

    private void logStep(OAuth2Authorization authorization, String step, String result, String detail, boolean general) {
        String clientId = clientIdOf(authorization);
        String clientType = clientClassifier.classify(clientId);
        String grantType = authorization.getAuthorizationGrantType() == null
                ? null : authorization.getAuthorizationGrantType().getValue();
        String fullDetail = (detail == null ? "" : detail + "; ") + "grant_type=" + grantType;
        if (general) {
            stepLogger.generalStep(step, clientType, clientId, authorization.getPrincipalName(), result, fullDetail);
        } else {
            stepLogger.step(step, clientType, clientId, authorization.getPrincipalName(), result, fullDetail);
        }
    }

    private String clientIdOf(OAuth2Authorization authorization) {
        var client = registeredClientRepository.findById(authorization.getRegisteredClientId());
        return client == null ? null : client.getClientId();
    }

    private String findAuthorizationIdForSupersededToken(String token) {
        String hash = sha256(token);
        return jdbcTemplate.query(
                "SELECT authorization_id FROM refresh_token_history WHERE token_hash = ?",
                (rs, rowNum) -> rs.getString("authorization_id"),
                hash
        ).stream().findFirst().orElse(null);
    }

    private static String tokenValue(OAuth2Authorization authorization) {
        OAuth2Authorization.Token<OAuth2RefreshToken> refreshToken = authorization.getRefreshToken();
        return refreshToken == null ? null : refreshToken.getToken().getTokenValue();
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes()));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
