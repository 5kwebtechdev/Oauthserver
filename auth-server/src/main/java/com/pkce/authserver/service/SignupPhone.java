package com.pkce.authserver.service;

/** Indian mobile format for signup. Existing account login is unaffected. */
public final class SignupPhone {
    public static final String MESSAGE =
            "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.";

    private SignupPhone() {}

    public static boolean invalid(String phone, String countryCode) {
        if (phone == null || phone.isBlank()) return false;
        String number = phone.trim().replaceAll("[\\s()\\-]", "");
        String code = countryCode == null ? "" : countryCode.trim();
        if (number.startsWith("+91") || number.startsWith("0091")) {
            number = number.substring(number.startsWith("+") ? 3 : 4);
        } else if (code.matches("(?:\\+|00)?91") || code.equalsIgnoreCase("IN")) {
            if (number.length() == 12 && number.startsWith("91")) number = number.substring(2);
        } else if (code.isEmpty() && number.length() == 12 && number.startsWith("91")) {
            number = number.substring(2);
        } else {
            return false;
        }
        return !number.matches("[6-9][0-9]{9}");
    }
}
