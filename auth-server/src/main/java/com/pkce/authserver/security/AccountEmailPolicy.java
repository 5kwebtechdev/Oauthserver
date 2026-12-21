package com.pkce.authserver.security;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.IDN;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public final class AccountEmailPolicy {
    private static final String MESSAGE =
            "Temporary or disposable email addresses are not allowed. Please use your personal email address.";
    private static final Pattern LOCAL_PART = Pattern.compile("[^\\s@\\p{Cntrl}]+");
    private static final Set<String> DISPOSABLE_DOMAINS = loadDomains();

    private AccountEmailPolicy() {}

    public static void requireAllowed(String email) {
        String value = email == null ? "" : email.strip();
        int separator = value.lastIndexOf('@');
        String domain = separator > 0 ? normalizeDomain(value.substring(separator + 1)) : "";
        if (value.length() > 254 || separator < 1 || separator > 64
                || !LOCAL_PART.matcher(value.substring(0, separator)).matches()
                || value.startsWith(".") || value.substring(0, separator).endsWith(".")
                || value.substring(0, separator).contains("..") || !domain.contains(".")) {
            throw new IllegalArgumentException("Please enter a valid email address.");
        }
        for (String suffix = domain; suffix.contains("."); suffix = suffix.substring(suffix.indexOf('.') + 1)) {
            if (DISPOSABLE_DOMAINS.contains(suffix)) throw new IllegalArgumentException(MESSAGE);
        }
    }

    private static String normalizeDomain(String value) {
        try {
            String domain = IDN.toASCII(value, IDN.USE_STD3_ASCII_RULES).toLowerCase(Locale.ROOT);
            return domain.endsWith(".") ? domain.substring(0, domain.length() - 1) : domain;
        } catch (IllegalArgumentException ex) {
            return "";
        }
    }

    private static Set<String> loadDomains() {
        Set<String> domains = new HashSet<>(Set.of("yopmail.com", "abowned.com", "guerrillamail.com",
                "mailinator.com", "temp-mail.org", "10minutemail.com", "throwawaymail.com", "getnada.com"));
        try (var source = AccountEmailPolicy.class.getResourceAsStream("/email-policy/disposable-domains.txt")) {
            if (source == null) throw new IllegalStateException("Disposable email domain list missing.");
            new String(source.readAllBytes(), StandardCharsets.UTF_8).lines()
                    .map(String::strip)
                    .filter(line -> !line.isEmpty() && !line.startsWith("#"))
                    .map(AccountEmailPolicy::normalizeDomain)
                    .filter(domain -> !domain.isEmpty())
                    .forEach(domains::add);
            return Set.copyOf(domains);
        } catch (IOException ex) {
            throw new UncheckedIOException("Unable to read disposable email domain list.", ex);
        }
    }
}
