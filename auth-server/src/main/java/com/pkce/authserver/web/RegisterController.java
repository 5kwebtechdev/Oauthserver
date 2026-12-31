package com.pkce.authserver.web;

import com.pkce.authserver.service.AppUserDetailsService;
import com.pkce.authserver.service.EmailService;
import com.pkce.authserver.service.GoogleIdentityVerifier;
import com.pkce.authserver.service.OtpService;
import com.pkce.authserver.service.RegistrationEventLogService;
import com.pkce.authserver.service.SecurityEventService;
import com.pkce.authserver.service.SecurityEventType;
import com.pkce.authserver.service.SessionLoginHelper;
import com.pkce.authserver.service.TurnstileVerificationService;
import com.pkce.authserver.service.TokenIssuanceService;
import com.pkce.authserver.service.SignupPhone;
import com.pkce.authserver.service.UserRegistrationService;
import com.pkce.authserver.superme.dto.RegisterRequest;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Registers a new SuperMeApp account and answers with tokens, so a brand-new user is signed in by
 * the same call that created them rather than having to log in again afterwards. The body is
 * SuperMeBE's own RegisterRequest and the account it creates is theirs - see
 * UserRegistrationService.
 *
 * The caller must prove they own the identifier being registered, by one of:
 *   - "otp": the code emailed by /api/auth/register/request-otp, or
 *   - "googleIdToken": a Google ID token whose verified email matches the one being registered.
 *
 * SuperMeBE's own /register has no such check because its /register/verify-otp ran first inside the
 * same app and the browser was trusted to have done it. This endpoint is reachable on its own, so
 * without proof here anyone could create an account against someone else's email address.
 */
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Slf4j
public class RegisterController {

    private static final String OTP_PURPOSE = "CONTINUE_WITH_EMAIL";

    private final UserRegistrationService registrationService;
    private final TokenIssuanceService tokenIssuanceService;
    private final GoogleIdentityVerifier googleIdentityVerifier;
    private final OtpService otpService;
    private final AppUserDetailsService appUserDetailsService;
    private final SessionLoginHelper sessionLoginHelper;
    private final EmailService emailService;
    private final TurnstileVerificationService turnstileVerificationService;
    private final SecurityEventService securityEventService;
    private final RegistrationEventLogService registrationEventLogService;
    private final ObjectMapper objectMapper;

    /**
     * Emails a one-time code to an address that does not have an account yet - SuperMeBE's
     * /register/generate-otp. /continue-with-email/request deliberately won't do this: that one is
     * the login flow and only ever sends to an address that already has an account.
     *
     * Captcha-gated before anything is sent, same reasoning as continue-with-email: the point is to
     * stop a bot before it triggers mail, not after.
     */
    @PostMapping("/register/request-otp")
    public ResponseEntity<Map<String, Object>> requestRegistrationOtp(
            @Valid @RequestBody ContinueWithEmailRequest request,
            HttpServletRequest httpRequest) {

        if (!turnstileVerificationService.verify(request.captchaToken(), httpRequest.getRemoteAddr())) {
            securityEventService.record(SecurityEventType.CAPTCHA_FAILED, request.email(),
                    httpRequest.getRemoteAddr(), "register/request-otp");
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "captcha_failed", "message", "Captcha verification failed."));
        }

        boolean alreadyRegistered = registrationService.accountExists(request.email());
        if (!alreadyRegistered) {
            emailService.sendOtpEmail(request.email(), otpService.issue(OTP_PURPOSE, request.email()));
        }
        registrationEventLogService.record(request.email(), "OTP_REQUESTED", !alreadyRegistered,
                alreadyRegistered ? "already registered" : null, null);

        return ResponseEntity.ok(Map.of(
                "alreadyRegistered", alreadyRegistered,
                "message", alreadyRegistered
                        ? "This email already has an account - sign in instead."
                        : "We've emailed you a code to confirm this address."
        ));
    }

    // Not @Valid: SuperMeBE's RegisterRequest has a phone @Pattern that rejects the "+91..." form
    // their own frontend sends, and their controller never applies it. UserRegistrationService does
    // the validation that matters, ported from their method.
    @PostMapping("/register")
    public ResponseEntity<Map<String, Object>> register(@RequestBody RegisterRequest request,
                                                        HttpServletRequest httpRequest,
                                                        HttpServletResponse httpResponse) {
        String requestId = java.util.UUID.randomUUID().toString().substring(0, 8);
        String identifier = StringUtils.hasText(request.getEmail()) ? request.getEmail() : request.getPhone();
        String proof = StringUtils.hasText(request.getGoogleIdToken()) ? "googleIdToken"
                : StringUtils.hasText(request.getOtp()) ? "otp" : "none";
        log.info("[register][requestId={}] received: identifier='{}' relationship={} hasName={} "
                        + "hasUsername={} proof={} remoteAddr={}",
                requestId, identifier, request.getRelationship(), StringUtils.hasText(request.getName()),
                StringUtils.hasText(request.getUsername()), proof, httpRequest.getRemoteAddr());

        log.info("""

                ===================================================================
                  REGISTER  [requestId={}]
                ===================================================================
                  STEP 1  Request received
                    identifier   : {}
                    relationship : {}
                    proof        : {}
                    remoteAddr   : {}
                -------------------------------------------------------------------
                  STEP 2  Payload
                    name           : {}
                    username       : {}
                    gender         : {}
                    dateOfBirth    : {}
                    email          : {}
                    phone          : {}
                    petName        : {}
                    avatarName     : {}
                    familyCode     : {}
                    familyName     : {}
                    referralCode   : {}
                    googleIdToken  : {}
                    clientStep     : {}
                ===================================================================""",
                requestId, field(identifier), field(request.getRelationship()), field(proof),
                field(httpRequest.getRemoteAddr()),
                field(request.getName()), field(request.getUsername()), field(request.getGender()),
                field(request.getDateOfBirth()), field(request.getEmail()), field(request.getPhone()),
                field(request.getPetName()), field(request.getAvatarName()), field(request.getFamilyCode()),
                field(request.getFamilyName()), field(request.getReferralCode()),
                tokenSummary(request.getGoogleIdToken()), field(request.getClientStep()));
        // Full payload, field by field, for RCA - never the raw request as a single log.info(request)
        // (Lombok's @Data toString() would print the plaintext password and full tokens). password
        // and otp are real secrets (a 4-6 digit otp is fully guessable/identifiable even "truncated",
        // unlike a long token) so both are reported only as present/absent; googleIdToken is merely
        // truncated, same convention as UserInfoAccessTokenResponseCustomizer uses for access/refresh
        // tokens, since seeing its first few characters is often enough to tell which client/flow
        // issued it without exposing the whole token.
        log.info("[register][requestId={}] payload: name='{}' username='{}' gender='{}' relationship='{}' "
                        + "dateOfBirth={} email='{}' countryCode='{}' phone='{}' petName='{}' avatarName='{}' "
                        + "avatarImageName='{}' familyCode='{}' familyName='{}' referralCode='{}' asChild={} "
                        + "unlockPotential={} hasPassword={} hasOtp={} googleIdToken={}",
                requestId, request.getName(), request.getUsername(), request.getGender(),
                request.getRelationship(), request.getDateOfBirth(), request.getEmail(), request.getCountryCode(),
                request.getPhone(), request.getPetName(), request.getAvatarName(), request.getAvatarImageName(),
                request.getFamilyCode(), request.getFamilyName(), request.getReferralCode(), request.getAsChild(),
                request.getUnlockPotential(), StringUtils.hasText(request.getPassword()),
                StringUtils.hasText(request.getOtp()), truncate(request.getGoogleIdToken()));

        String payload = registerPayloadFor(request);

        if (SignupPhone.invalid(request.getPhone(), request.getCountryCode())) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "invalid_phone", "message", SignupPhone.MESSAGE));
        }
        if (registrationService.phoneIsTakenByAnotherAccount(
                request.getEmail(), request.getPhone(), request.getCountryCode())) {
            log.info("[register][requestId={}] rejected: phone_already_registered", requestId);
            registrationEventLogService.record(identifier, "REGISTER", false, "phone_already_registered", payload);
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "phone_already_registered",
                    "message", "This phone number is already linked to another account."));
        }
        log.info("  STEP 3  [requestId={}] verifying identifier ownership (proof={})", requestId, proof);
        try {
            verifyIdentifierOwnership(request);
        } catch (BadCredentialsException e) {
            log.info("  STEP 3  [requestId={}] FAILED - {}", requestId, e.getMessage());
            log.info("[register][requestId={}] rejected: verification_failed - {}", requestId, e.getMessage());
            registrationEventLogService.record(identifier, "googleIdToken".equals(proof) ? "GOOGLE_TOKEN_VERIFIED" : "OTP_VERIFIED",
                    false, e.getMessage(), null);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "verification_failed", "message", e.getMessage()));
        }
        log.info("  STEP 3  [requestId={}] OK - identifier ownership verified", requestId);
        registrationEventLogService.record(identifier, "googleIdToken".equals(proof) ? "GOOGLE_TOKEN_VERIFIED" : "OTP_VERIFIED",
                true, null, null);

        backfillNameIfMissing(request, requestId);

        log.info("  STEP 4  [requestId={}] creating account", requestId);
        UserRegistrationService.Result result;
        try {
            result = registrationService.register(request);
        } catch (UserRegistrationService.RegistrationException e) {
            log.info("  STEP 4  [requestId={}] FAILED - {}", requestId, e.getMessage());
            log.info("[register][requestId={}] rejected: registration_failed - {}", requestId, e.getMessage());
            registrationEventLogService.record(identifier, "REGISTER", false, e.getMessage(), payload);
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "registration_failed", "message", e.getMessage()));
        } catch (IllegalStateException e) {
            // Writes are switched off on this deployment.
            log.warn("  STEP 4  [requestId={}] FAILED - registration disabled: {}", requestId, e.getMessage());
            log.warn("[register][requestId={}] rejected: registration_disabled - {}", requestId, e.getMessage());
            registrationEventLogService.record(identifier, "REGISTER", false, e.getMessage(), payload);
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("error", "registration_disabled", "message", e.getMessage()));
        }
        log.info("  STEP 4  [requestId={}] OK - userId={}, newlyCreated={}",
                requestId, result.user().getId(), result.newlyCreated());

        Map<String, Object> body = new LinkedHashMap<>(tokenIssuanceService.issueTokens(result.user()));

        // Also establish the browser session and report where the original /oauth2/authorize
        // request wanted to go, so both kinds of caller are served by one response: a mobile or
        // server-side client just uses the tokens above, while a browser mid-PKCE-flow can follow
        // redirectTo and complete the authorization it started, arriving already signed in.
        UserDetails userDetails = appUserDetailsService.loadVerifiedUser(result.user());
        body.put("redirectTo", sessionLoginHelper.establishSessionAndResolveRedirect(
                userDetails, httpRequest, httpResponse));
        body.put("newUser", result.newlyCreated());
        if (result.registrationStatus() != null) {
            body.put("registrationStatus", result.registrationStatus().name());
        }

        log.info("[register][requestId={}] success: userId={} identifier='{}' newUser={} proof={}",
                requestId, result.user().getId(), identifier, result.newlyCreated(), proof);
        registrationEventLogService.record(identifier, "REGISTER", true,
                result.newlyCreated() ? "newUser" : "existingUser", payload);

        log.info("""

                ===================================================================
                  REGISTER  [requestId={}]  RESULT: SUCCESS
                ===================================================================
                  userId       : {}
                  identifier   : {}
                  newUser      : {}
                  proof        : {}
                ===================================================================""",
                requestId, result.user().getId(), field(identifier), result.newlyCreated(), proof);

        return ResponseEntity.status(result.newlyCreated() ? HttpStatus.CREATED : HttpStatus.OK).body(body);
    }

    /** Readable log value: {@code **MISSING**} for a null/blank field, the value otherwise. */
    private static String field(Object value) {
        if (value == null) {
            return "**MISSING**";
        }
        String s = value.toString();
        return s.isBlank() ? "**MISSING**" : s;
    }

    /**
     * Never logs the raw Google ID token (it's a live bearer credential, usable to impersonate the
     * user until it expires) - just enough of it to correlate/debug which token/flow this was.
     */
    private static String tokenSummary(String token) {
        if (!StringUtils.hasText(token)) {
            return "**MISSING**";
        }
        if (token.length() <= 24) {
            return token + " (len=" + token.length() + ")";
        }
        return token.substring(0, 12) + "..." + token.substring(token.length() - 6) + " (len=" + token.length() + ")";
    }

    // Every field of the request except real secrets (password reported as present/absent only,
    // otp/googleIdToken omitted entirely - they're proof-of-ownership tokens, not profile data,
    // and this controller's own [register][requestId=...] payload log never prints them either).
    // Built via Jackson/a Map rather than manual string concatenation so a value containing a
    // quote or backslash (e.g. a family name) can't break the JSON.
    private String registerPayloadFor(RegisterRequest request) {
        Map<String, Object> fields = new LinkedHashMap<>();
        fields.put("name", request.getName());
        fields.put("username", request.getUsername());
        fields.put("gender", request.getGender());
        fields.put("relationship", request.getRelationship());
        fields.put("dateOfBirth", request.getDateOfBirth());
        fields.put("hasPassword", StringUtils.hasText(request.getPassword()));
        fields.put("petName", request.getPetName());
        fields.put("avatarName", request.getAvatarName());
        fields.put("avatarImageName", request.getAvatarImageName());
        fields.put("familyCode", request.getFamilyCode());
        fields.put("familyName", request.getFamilyName());
        fields.put("referralCode", request.getReferralCode());
        fields.put("asChild", request.getAsChild());
        fields.put("unlockPotential", request.getUnlockPotential());
        fields.put("email", request.getEmail());
        fields.put("countryCode", request.getCountryCode());
        fields.put("phone", request.getPhone());
        try {
            return objectMapper.writeValueAsString(fields);
        } catch (JsonProcessingException e) {
            return null;
        }
    }

    /**
     * The web Google sign-up flow sometimes requests only the "email" scope, so its ID token
     * carries no "name" claim - and the FE form for that path doesn't collect one either, so the
     * request arrives with no name at all even though the identity is genuinely proven. Rather
     * than hard-reject an otherwise-valid, Google-proven registration over a missing display
     * name, fall back first to the token's own "name" claim (native/mobile Google sign-up, which
     * does request "profile", already has one and is unaffected), then to the username already
     * being submitted. A request that already has a name is never touched.
     */
    private static String truncate(String value) {
        if (!StringUtils.hasText(value)) {
            return "none";
        }
        return value.length() <= 16 ? value : value.substring(0, 16) + "...(" + value.length() + " chars)";
    }

    private void backfillNameIfMissing(RegisterRequest request, String requestId) {
        if (StringUtils.hasText(request.getName())) {
            return;
        }
        if (StringUtils.hasText(request.getGoogleIdToken())) {
            try {
                String googleName = googleIdentityVerifier.verify(request.getGoogleIdToken())
                        .getClaimAsString("name");
                if (StringUtils.hasText(googleName)) {
                    request.setName(googleName);
                    log.info("[register][requestId={}] name backfilled from Google token claim", requestId);
                    return;
                }
            } catch (Exception e) {
                // Identity was already verified above; a second failure here just means there's
                // no usable name claim on the token, so fall through to the username fallback.
                log.debug("[register][requestId={}] could not re-read Google token for name backfill: {}",
                        requestId, e.getMessage());
            }
        }
        if (StringUtils.hasText(request.getUsername())) {
            request.setName(request.getUsername());
            log.info("[register][requestId={}] name backfilled from username (no name provided, "
                    + "no usable Google name claim)", requestId);
        }
    }

    /**
     * A Google token proves the email it carries; an OTP proves the email it was sent to. Either
     * way the proven address has to be the one being registered, or the proof is for someone else's
     * account. Phone-only registrations therefore need the Google path or an email as well - there
     * is no SMS sender in this project to verify a number with.
     */
    private void verifyIdentifierOwnership(RegisterRequest request) {
        String email = StringUtils.hasText(request.getEmail()) ? request.getEmail().trim() : null;

        if (StringUtils.hasText(request.getGoogleIdToken())) {
            String verifiedEmail = googleIdentityVerifier.verifiedEmailOf(request.getGoogleIdToken());
            if (email == null || !verifiedEmail.equalsIgnoreCase(email)) {
                throw new BadCredentialsException(
                        "The Google account (" + verifiedEmail + ") does not match the email being registered");
            }
            return;
        }

        if (StringUtils.hasText(request.getOtp())) {
            if (email == null) {
                throw new BadCredentialsException("An email is required to verify the code");
            }
            if (!otpService.verify(OTP_PURPOSE, email, request.getOtp())) {
                throw new BadCredentialsException("Incorrect or expired code");
            }
            return;
        }

        throw new BadCredentialsException(
                "Registration needs proof of the email: send either 'otp' or 'googleIdToken'");
    }
}
