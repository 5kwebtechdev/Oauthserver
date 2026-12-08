package com.pkce.authserver.logging;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Labels an OAuth client_id as WEB, ANDROID or ADMIN purely for the step logs
 * (AuthFlowStepLogger) - never used for an actual security decision, that stays
 * AdminLoginContextFilter's job. Mirrors the same client ids AuthorizationServerConfig and
 * AdminLoginContextFilter already use.
 */
@Component
public class AuthClientClassifier {

    @Value("${app.security.client.id:}")
    private String appClientId;

    @Value("${app.security.additional-client.id:}")
    private String additionalAppClientId;

    @Value("${app.frontend.admin-client-id:}")
    private String adminClientId;

    @Value("${app.frontend.admin-dev-client-id:}")
    private String adminDevClientId;

    @Value("${app.frontend.apk-dev-client-id:}")
    private String apkDevClientId;

    @Value("${app.frontend.android-dev-client-id:}")
    private String androidDevClientId;

    @Value("${app.security.android-dev-client.id:}")
    private String androidNativeClientId;

    public String classify(String clientId) {
        if (clientId == null || clientId.isBlank()) {
            return "UNKNOWN";
        }
        if (clientId.equals(adminClientId) || clientId.equals(adminDevClientId)) {
            return "ADMIN";
        }
        if (clientId.equals(apkDevClientId) || clientId.equals(androidDevClientId)
                || clientId.equals(androidNativeClientId)) {
            return "ANDROID";
        }
        if (clientId.equals(appClientId) || clientId.equals(additionalAppClientId)) {
            return "WEB";
        }
        return "UNKNOWN (" + clientId + ")";
    }
}
