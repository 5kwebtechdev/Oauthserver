package com.pkce.authserver.security;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AccountEmailPolicyTest {
    @Test
    void blocksDisposableDomainsAndTheirSubdomains() {
        for (String domain : new String[]{"yopmail.com", "abowned.com", "guerrillamail.com",
                "mailinator.com", "temp-mail.org", "10minutemail.com", "throwawaymail.com",
                "getnada.com", "YOPMAIL.COM", "mail.yopmail.com", "mohmal.com"}) {
            assertTrue(assertThrows(IllegalArgumentException.class,
                    () -> AccountEmailPolicy.requireAllowed("sample@" + domain))
                    .getMessage().startsWith("Temporary or disposable"), domain);
        }
    }

    @Test
    void acceptsLegitimateProvidersAndRejectsMalformedAddresses() {
        for (String domain : new String[]{"gmail.com", "outlook.com", "yahoo.com",
                "privaterelay.appleid.com", "yopmail.com.example.org"}) {
            assertDoesNotThrow(() -> AccountEmailPolicy.requireAllowed("sample+test@" + domain));
        }
        for (String address : new String[]{"invalid", "@example.com", "a@@example.com",
                "x@-example.com", "a..b@example.com"}) {
            assertThrows(IllegalArgumentException.class, () -> AccountEmailPolicy.requireAllowed(address));
        }
    }
}
