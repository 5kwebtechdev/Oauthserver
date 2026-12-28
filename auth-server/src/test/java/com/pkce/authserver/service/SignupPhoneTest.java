package com.pkce.authserver.service;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class SignupPhoneTest {
    @Test void checksIndianNumbersOnly() {
        for (String value : new String[]{"3723273821", "3625436958", "5123456789", "98765", "98123456789", "98765abc12"})
            assertTrue(SignupPhone.invalid(value, "+91"));
        assertTrue(SignupPhone.invalid("+913723273821", null));
        for (String value : new String[]{"", "6123456789", "7123456789", "8123456789", "9123456789", "+91 9123456789", "00919123456789"})
            assertFalse(SignupPhone.invalid(value, "+91"));
        assertFalse(SignupPhone.invalid(null, "+91"));
        assertFalse(SignupPhone.invalid("3723273821", "+1"));
        assertTrue(SupermeUserLookup.phoneLookupCandidates("9123456789", "+91").contains("+919123456789"));
    }
}
