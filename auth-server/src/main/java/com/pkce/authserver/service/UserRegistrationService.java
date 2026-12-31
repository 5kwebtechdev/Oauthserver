package com.pkce.authserver.service;

import com.pkce.authserver.config.SupermeProperties;
import com.pkce.authserver.entity.RegistrationStatus;
import com.pkce.authserver.entity.ReferralPopupEvent;
import com.pkce.authserver.entity.ReferralReward;
import com.pkce.authserver.repository.AvatarRepository;
import com.pkce.authserver.repository.FamilyMemberRepository;
import com.pkce.authserver.repository.FamilyRepository;
import com.pkce.authserver.repository.PetRepository;
import com.pkce.authserver.repository.ReferralPopupEventRepository;
import com.pkce.authserver.repository.ReferralRewardRepository;
import com.pkce.authserver.repository.SupermeUserRepository;
import com.pkce.authserver.repository.UserPasswordRepository;
import com.pkce.authserver.superme.dto.RegisterRequest;
import com.pkce.authserver.superme.enums.AgeGroup;
import com.pkce.authserver.superme.enums.Relationship;
import com.pkce.authserver.superme.model.Avatar;
import com.pkce.authserver.superme.model.CoinTransaction;
import com.pkce.authserver.superme.model.Family;
import com.pkce.authserver.superme.model.FamilyMember;
import com.pkce.authserver.superme.model.Pet;
import com.pkce.authserver.superme.model.User;
import com.pkce.authserver.superme.model.UserPassword;
import com.pkce.authserver.superme.util.AvatarNameGenerator;
import com.pkce.authserver.superme.util.FamilyCodeGenerator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.sql.Date;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Registration, ported from SuperMeBE's UserService.registerUser so an account created here is
 * indistinguishable from one their own app created: same required fields, same onboarding-step
 * arithmetic, same avatar auto-creation, same family rules and member limits, same coin bonuses
 * and ledger entries, same referral handling.
 *
 * Three things from their version are deliberately not carried over, each for a concrete reason:
 *
 *   - **The admin-email uniqueness check.** Theirs calls emailUniquenessValidator against a second
 *     datasource (mindfullAdmin). This server has one datasource and no business reading their
 *     admin tables, so an email already belonging to an admin is not rejected here.
 *   - **Badge/achievement triggers.** Those belong to subsystems this server does not carry.
 *
 * Everything here is gated on app.superme.writes-enabled: registration inserts rows into a live
 * production database shared with a running app, so it is off unless deliberately switched on.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class UserRegistrationService {

    // Not private: SupermeOtpService's sendOtp also needs this to decide whether an in-progress
    // (not yet fully onboarded) account may still request another OTP to resume registration.
    public static final int ONBOARDING_STEP_COMPLETE = 7;
    private static final int REFERRAL_BONUS_COINS = 100;
    private static final int PARENT_REGISTRATION_BONUS_COINS = 500;
    private static final int SIGNUP_BONUS_COINS = 10;
    private static final int MAX_CHILDREN_PER_FAMILY = 2;
    private static final int MAX_PARENTS_PER_FAMILY = 2;

    private static final Set<String> ALLOWED_USER_GENDERS = Set.of(
            "male",
            "female",
            "prefer_not_to_say"
    );

    private final SupermeUserRepository userRepository;
    private final UserPasswordRepository userPasswordRepository;
    private final FamilyRepository familyRepository;
    private final FamilyMemberRepository familyMemberRepository;
    private final AvatarRepository avatarRepository;
    private final PetRepository petRepository;
    private final CoinTransactionWriter coinTransactionWriter;
    private final ReferralRewardRepository referralRewardRepository;
    private final ReferralPopupEventRepository referralPopupEventRepository;
    private final PasswordEncoder passwordEncoder;
    private final SupermeProperties supermeProperties;
    private final JdbcTemplate jdbcTemplate;
    private final RegistrationProgressService registrationProgressService;

    /** Thrown for every rejection a caller can fix, mapped to 400 by RegisterController. */
    public static class RegistrationException extends RuntimeException {
        public RegistrationException(String message) {
            super(message);
        }
    }

    public record Result(User user, boolean newlyCreated, RegistrationStatus registrationStatus) {
    }

    /** Whether an account already exists for this email - used before emailing a registration code. */
    @Transactional(readOnly = true)
    public boolean accountExists(String email) {
        return email != null && userRepository.findByEmail(email.trim()).isPresent();
    }

    /**
     * SuperMeBE's checkAlreadyRegisteredUser rule: anything containing '@' is looked up as an
     * email, everything else as a phone number. Their version also checks the Admin tables, which
     * live in a second datasource this server does not have.
     */
    @Transactional(readOnly = true)
    public boolean identifierIsTaken(String identifier) {
        return identifierIsTaken(identifier, null);
    }

    @Transactional(readOnly = true)
    public boolean identifierIsTaken(String identifier, String countryCode) {
        if (identifier == null || identifier.isBlank()) {
            return false;
        }
        String trimmed = identifier.trim();
        // Unchanged legacy behavior: any existing row counts as taken, regardless of registration
        // progress. This answers the FE's "is this identifier available" check (e.g. while typing
        // on the signup form) and is a separate contract from send-otp's own resume gate below -
        // deliberately not wired to registration_progress.
        return trimmed.contains("@")
                ? userRepository.findByEmail(trimmed).isPresent()
                : !findPhoneMatches(trimmed, countryCode).isEmpty();
    }

    /** True when this phone is owned by an account other than the supplied email account. */
    @Transactional(readOnly = true)
    public boolean phoneIsTakenByAnotherAccount(String email, String phone, String countryCode) {
        List<User> phoneMatches = findPhoneMatches(phone, countryCode);
        if (phoneMatches.isEmpty()) {
            return false;
        }
        User emailUser = email != null && !email.isBlank()
                ? userRepository.findByEmail(email.trim()).orElse(null)
                : null;
        return emailUser == null || phoneMatches.stream().anyMatch(phoneUser -> !sameUser(phoneUser, emailUser));
    }

    @Transactional
    public Result register(RegisterRequest request) {
        String proof = StringUtils.hasText(request.getGoogleIdToken()) ? "googleIdToken"
                : StringUtils.hasText(request.getOtp()) ? "otp" : "none";
        log.info("""

                ===================================================================
                  USER REGISTRATION  (proof={})
                ===================================================================
                  STEP R1  Entry
                    name         : {}
                    email        : {}
                    phone        : {}
                    relationship : {}
                    familyCode   : {}
                    familyName   : {}
                    referralCode : {}
                    clientStep   : {}
                ===================================================================""",
                proof, field(request.getName()), field(request.getEmail()), field(request.getPhone()),
                field(request.getRelationship()), field(request.getFamilyCode()), field(request.getFamilyName()),
                field(request.getReferralCode()), field(request.getClientStep()));

        if (!supermeProperties.isWritesEnabled()) {
            log.warn("  STEP R1 FAILED - registration disabled (app.superme.writes-enabled=false)");
            throw new IllegalStateException("Registration is disabled on this server (app.superme.writes-enabled=false)");
        }

        // Basic validations - same order and same messages as theirs.
        log.info("  STEP R2 - basic field validation");
        if (request.getName() == null || request.getName().isEmpty()) {
            log.warn("  STEP R2 FAILED - name missing");
            throw new RegistrationException("Name is required.");
        }
        if ((request.getEmail() == null || request.getEmail().isBlank())
                && (request.getPhone() == null || request.getPhone().isBlank())) {
            log.warn("  STEP R2 FAILED - neither email nor phone provided");
            throw new RegistrationException("Either email or phone must be provided.");
        }
        String normalizedGender = normalizeUserGender(request.getGender());
        if (request.getDateOfBirth() == null) {
            log.warn("  STEP R2 FAILED - dateOfBirth missing");
            throw new RegistrationException("Date of birth is required.");
        }
        if (request.getRelationship() == null || request.getRelationship().isEmpty()) {
            log.warn("  STEP R2 FAILED - relationship missing");
            throw new RegistrationException("Relationship is required (CHILD, PARENT, SELF).");
        }
        log.info("  STEP R2 OK - gender normalized to '{}'", normalizedGender);

        // Check email and phone independently. Falling back to phone only when email is absent
        // misses a new email paired with a number already owned by another account, and could
        // patch that unrelated account during incomplete onboarding.
        log.info("  STEP R3 - checking existing accounts by email and phone");
        User emailUser = request.getEmail() != null && !request.getEmail().isBlank()
                ? userRepository.findByEmail(request.getEmail().trim()).orElse(null)
                : null;
        List<User> phoneMatches = findPhoneMatches(request.getPhone(), request.getCountryCode());
        if (phoneMatches.size() > 1) {
            log.warn("  STEP R3 FAILED - phone matched {} different accounts", phoneMatches.size());
            throw new RegistrationException("User already exists with the provided email or phone.");
        }
        User phoneUser = phoneMatches.isEmpty() ? null : phoneMatches.get(0);
        if (phoneUser != null && (emailUser == null || !sameUser(phoneUser, emailUser))) {
            log.warn("  STEP R3 FAILED - phone belongs to a different account than the email (phoneUserId={}, emailUserId={})",
                    phoneUser.getId(), emailUser == null ? null : emailUser.getId());
            throw new RegistrationException("User already exists with the provided email or phone.");
        }
        User existingUser = emailUser;
        log.info("  STEP R3 OK - existingUser found={}", existingUser != null);

        if (existingUser != null) {
            String email = existingUser.getEmail();
            log.info("  STEP R4 - RESUME path (existingUser id={}), checking if onboarding already fully done", existingUser.getId());
            if (registrationProgressService.isFullyDone(email)) {
                log.warn("  STEP R4 FAILED - onboarding already fully done for userId={}", existingUser.getId());
                throw new RegistrationException("User already exists with the provided email or phone.");
            }
            // Onboarding is still in progress for this email/phone: patch just the newly-completed
            // step(s) instead of re-running full registration, which would duplicate
            // avatars/coins/family rows on every retry.
            User patched = patchOnboardingProgress(existingUser, request);
            log.info("  STEP R4 OK - resumed onboarding for userId={} ({}), onboardingStep now {}",
                    patched.getId(), patched.getName(), patched.getOnboardingStep());
            RegistrationStatus status = statusFor(patched.getPet() != null, request);
            if (email != null) {
                status = registrationProgressService.advanceTo(email, status);
            }
            log.info("""

                    ===================================================================
                      USER REGISTRATION  RESULT: SUCCESS (resumed)
                    ===================================================================
                      userId : {}
                      status : {}
                    ===================================================================""",
                    patched.getId(), status);
            return new Result(patched, false, status);
        }

        // Username is optional but must be unique when provided.
        log.info("  STEP R5 - NEW ACCOUNT path, checking username uniqueness");
        String normalizedUsername = (request.getUsername() != null && !request.getUsername().isBlank())
                ? request.getUsername().trim() : null;
        if (normalizedUsername != null && userRepository.existsByUsername(normalizedUsername)) {
            log.warn("  STEP R5 FAILED - username '{}' already taken", normalizedUsername);
            throw new RegistrationException("Username is already taken.");
        }
        log.info("  STEP R5 OK - username={}", field(normalizedUsername));

        Relationship relationship = parseRelationship(request.getRelationship());
        String familyCode = request.getFamilyCode();

        User user = new User();
        user.setName(request.getName());
        user.setUsername(normalizedUsername);
        user.setGender(normalizedGender);
        user.setRelationship(relationship);
        user.setDateOfBirth(request.getDateOfBirth());
        user.setEmail(request.getEmail());
        user.setPhone(request.getPhone() != null && !request.getPhone().isEmpty() ? request.getPhone() : null);
        LocalDateTime now = LocalDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
        user.setCreatedDateTime(now);
        user.setLastActiveTime(now);
        int baseStep = (request.getPetName() != null && !request.getPetName().isBlank()) ? 6 : 5;
        user.setOnboardingStep(Boolean.TRUE.equals(request.getUnlockPotential()) ? ONBOARDING_STEP_COMPLETE : baseStep);
        user.setEmailVerified(true);
        log.info("  STEP R6 - building user row (relationship={}, baseOnboardingStep={})", relationship, baseStep);

        log.info("  STEP R7 - applying referral code if present");
        User referrer = applyReferralToNewUser(request, user);
        log.info("  STEP R7 {} - referrer={}", referrer != null ? "OK" : "SKIPPED (no/no-op referral code)",
                referrer != null ? referrer.getId() : "n/a");

        User savedUser = userRepository.save(user);
        syncUserProfile(savedUser);
        log.info("  STEP R8 OK - user row saved, userId={}", savedUser.getId());

        if (referrer != null) {
            recordCoins(savedUser, REFERRAL_BONUS_COINS, "REFERRAL_BONUS",
                    "Referral bonus: used referral code of " + referrer.getName());
        }

        // Pet: find-or-create so unknown names never produce a 404.
        log.info("  STEP R9 - pet assignment (petName={})", field(request.getPetName()));
        if (request.getPetName() != null && !request.getPetName().isBlank()) {
            Pet pet = petRepository.findByPetName(request.getPetName())
                    .or(() -> petRepository.findByUrl(request.getPetName()))
                    .orElseGet(() -> petRepository.save(Pet.builder()
                            .petName(request.getPetName())
                            .url(request.getPetName())
                            .build()));
            user.setPet(pet);
            log.info("  STEP R9 OK - pet id={}", pet.getId());
        } else {
            log.info("  STEP R9 SKIPPED - no petName in request");
        }

        // Avatar auto-creation.
        log.info("  STEP R10 - avatar auto-creation");
        Avatar avatar = new Avatar();
        avatar.setAvatarName(generateUniqueAvatarName(user.getName()));
        avatar.setAvatarImageName(request.getAvatarImageName());
        avatar.setGender(user.getGender());
        avatar = avatarRepository.save(avatar);
        user.setAvatar(avatar);
        log.info("  STEP R10 OK - avatar id={}, name={}", avatar.getId(), avatar.getAvatarName());

        log.info("  STEP R11 - family attach/create (relationship={}, familyCode={})", relationship, field(familyCode));
        try {
            user = attachFamily(user, relationship, familyCode, request);
            log.info("  STEP R11 OK - familyId={}", user.getFamily() != null ? user.getFamily().getId() : "**MISSING** (SELF/no family)");
        } catch (RegistrationException ex) {
            log.warn("  STEP R11 FAILED - {}", ex.getMessage());
            throw ex;
        }

        // Parent gets 500 starter coins to assign tasks/habits to children.
        log.info("  STEP R12 - crediting signup coin bonus");
        if (relationship == Relationship.PARENT) {
            user.setCoins(user.getCoins() + PARENT_REGISTRATION_BONUS_COINS);
            user.setLifetimeCoinsEarned(user.getLifetimeCoinsEarned() + PARENT_REGISTRATION_BONUS_COINS);
        } else {
            user.setCoins(user.getCoins() + SIGNUP_BONUS_COINS);
            user.setLifetimeCoinsEarned(user.getLifetimeCoinsEarned() + SIGNUP_BONUS_COINS);
        }

        savedUser = userRepository.save(user);
        log.info("  STEP R12 OK - coins now {}", savedUser.getCoins());

        if (relationship == Relationship.PARENT) {
            recordCoins(savedUser, PARENT_REGISTRATION_BONUS_COINS, "REGISTRATION_BONUS",
                    "Welcome bonus: 500 coins awarded on parent registration");
        } else {
            recordCoins(savedUser, SIGNUP_BONUS_COINS, "FIRST_SIGNUP_BONUS",
                    "First signup bonus: 10 coins awarded");
        }

        log.info("  STEP R13 - password set (hasPassword={})", request.getPassword() != null && !request.getPassword().isEmpty());
        if (request.getPassword() != null && !request.getPassword().isEmpty()) {
            UserPassword userPassword = new UserPassword();
            userPassword.setUser(savedUser);
            userPassword.setPassword(passwordEncoder.encode(request.getPassword()));
            userPasswordRepository.save(userPassword);
        }

        if (savedUser.getFamily() != null) {
            FamilyMember member = new FamilyMember();
            member.setFamily(savedUser.getFamily());
            member.setUser(savedUser);
            member.setDateOfBirth(savedUser.getDateOfBirth());
            familyMemberRepository.save(member);
            log.info("  STEP R14 OK - family member record saved");
        }

        if (referrer != null) {
            LocalDateTime referralCreatedAt = LocalDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
            referralRewardRepository.save(ReferralReward.builder()
                    .referrer(referrer)
                    .referredUserId(savedUser.getId())
                    .referredUserName(savedUser.getName())
                    .coins(REFERRAL_BONUS_COINS)
                    .notified(false)
                    .createdAt(referralCreatedAt)
                    .build());

            recordReferralPopupEvent(savedUser.getId(), ReferralPopupEvent.Type.REFERRAL_RECEIVED,
                    referrer.getId(), referralCreatedAt);
            recordReferralPopupEvent(referrer.getId(), ReferralPopupEvent.Type.REFERRAL_JOINED,
                    savedUser.getId(), referralCreatedAt);
            log.info("  STEP R15 OK - referral reward recorded for referrerId={}", referrer.getId());
        }

        if (request.getFamilyCode() != null && !request.getFamilyCode().isBlank()) {
            Integer registeredUserId = savedUser.getId();
            familyRepository.findByFamilyCode(request.getFamilyCode()).ifPresent(existedFamily -> {
                if (existedFamily.getCreatedBy() == null) {
                    existedFamily.setCreatedBy(registeredUserId);
                    familyRepository.save(existedFamily);
                }
            });
        }

        RegistrationStatus newStatus = statusFor(savedUser.getPet() != null, request);
        if (savedUser.getEmail() != null) {
            // reset, not advanceTo: this is a brand-new User row (existingUser was null above), so
            // any existing progress row for this email belongs to a prior, unrelated account (e.g.
            // one that was deleted and had this email reused) - advanceTo would leave a stale
            // UNLOCK_POTENTIAL_DONE in place and block this new account's own unlock-potential step.
            newStatus = registrationProgressService.reset(savedUser.getEmail(), newStatus);
        }
        log.info("""

                ===================================================================
                  USER REGISTRATION  RESULT: SUCCESS (new account)
                ===================================================================
                  userId        : {}
                  name          : {}
                  email         : {}
                  phone         : {}
                  relationship  : {}
                  viaReferral   : {}
                  onboardingStep: {}
                  status        : {}
                ===================================================================""",
                savedUser.getId(), savedUser.getName(), field(savedUser.getEmail()), field(savedUser.getPhone()),
                relationship, referrer != null, savedUser.getOnboardingStep(), newStatus);
        return new Result(savedUser, true, newStatus);
    }

    /** Readable log value: {@code **MISSING**} for a null/blank field, the value otherwise. */
    private static String field(Object value) {
        if (value == null) return "**MISSING**";
        String s = value.toString();
        return s.isBlank() ? "**MISSING**" : s;
    }

    /** The registration_progress step that a register() call (new or resumed) has just reached. */
    private static RegistrationStatus statusFor(boolean hasPet, RegisterRequest request) {
        if (Boolean.TRUE.equals(request.getUnlockPotential())) {
            return RegistrationStatus.UNLOCK_POTENTIAL_DONE;
        }
        return hasPet ? RegistrationStatus.PET_SELECTED : RegistrationStatus.REGISTERED_WITHOUT_PET;
    }

    private List<User> findPhoneMatches(String phone, String countryCode) {
        List<User> matches = new ArrayList<>();
        for (String candidate : SupermeUserLookup.phoneLookupCandidates(phone, countryCode)) {
            userRepository.findByPhone(candidate).ifPresent(found -> {
                if (matches.stream().noneMatch(existing -> sameUser(existing, found))) {
                    matches.add(found);
                }
            });
        }
        return matches;
    }

    private static boolean sameUser(User first, User second) {
        return first != null && second != null && first.getId() != null
                && first.getId().equals(second.getId());
    }

    /**
     * Credits the referrer and flags the new user, mirroring theirs. The new user's own coin
     * transaction is written by the caller, once the insert has given them an id.
     */
    private User applyReferralToNewUser(RegisterRequest request, User user) {
        if (request.getReferralCode() == null || request.getReferralCode().isBlank()) {
            return null;
        }
        User referrer = userRepository.findByReferralCodeIgnoreCase(request.getReferralCode().trim())
                .orElseThrow(() -> new RegistrationException("Invalid referral code."));

        referrer.setCoins(referrer.getCoins() + REFERRAL_BONUS_COINS);
        referrer.setLifetimeCoinsEarned(referrer.getLifetimeCoinsEarned() + REFERRAL_BONUS_COINS);
        referrer.setReferralCount(referrer.getReferralCount() + 1);
        // Both sides are rewarded: the joining user also gets 100 coins.
        user.setCoins(user.getCoins() + REFERRAL_BONUS_COINS);
        user.setLifetimeCoinsEarned(user.getLifetimeCoinsEarned() + REFERRAL_BONUS_COINS);
        user.setJoinedWithReferral(true);
        user.setUsedReferralCode(request.getReferralCode().trim());
        userRepository.save(referrer);

        recordCoins(referrer, REFERRAL_BONUS_COINS, "REFERRAL_BONUS",
                "Referral bonus: invited new user " + user.getName());
        return referrer;
    }

    private void recordReferralPopupEvent(Integer recipientUserId, ReferralPopupEvent.Type type,
                                          Integer relatedUserId, LocalDateTime createdAt) {
        if (referralPopupEventRepository.existsByRecipientUserIdAndTypeAndRelatedUserId(
                recipientUserId, type, relatedUserId)) {
            return;
        }
        referralPopupEventRepository.save(ReferralPopupEvent.builder()
                .eventId(UUID.randomUUID().toString())
                .recipientUserId(recipientUserId)
                .type(type)
                .relatedUserId(relatedUserId)
                .amount(REFERRAL_BONUS_COINS)
                .bothRewarded(true)
                .createdAt(createdAt)
                .build());
    }

    private User attachFamily(User user, Relationship relationship, String familyCode, RegisterRequest request) {
        if (relationship == Relationship.CHILD) {
            if (familyCode == null || familyCode.isBlank()) {
                throw new RegistrationException("Family code is mandatory for child registration.");
            }
            Optional<Family> optionalFamily = familyRepository.findByFamilyCode(familyCode);
            if (optionalFamily.isPresent()) {
                Family existingFamily = optionalFamily.get();
                long childCount = familyMemberRepository.countByRelationship(existingFamily, Relationship.CHILD);
                if (childCount >= MAX_CHILDREN_PER_FAMILY) {
                    throw new RegistrationException("This family already has the maximum number of children (2).");
                }
                user.setFamily(existingFamily);
            }
            return user;
        }

        if (relationship == Relationship.PARENT) {
            if (familyCode != null && !familyCode.isBlank()) {
                Optional<Family> optionalFamily = familyRepository.findByFamilyCode(familyCode);
                if (optionalFamily.isPresent()) {
                    // Co-parent joining an existing family.
                    Family existingFamily = optionalFamily.get();
                    long parentCount = familyMemberRepository.countByRelationship(existingFamily, Relationship.PARENT);
                    if (parentCount >= MAX_PARENTS_PER_FAMILY) {
                        throw new RegistrationException("This family already has the maximum number of parents (2).");
                    }
                    user.setFamily(existingFamily);
                    return user;
                }
                // Fresh parent creating a new family using the client-provided code.
                user = userRepository.save(user); // ensure ID available for createdBy
                user.setFamily(createFamily(
                        request.getFamilyName() != null ? request.getFamilyName() : user.getName() + "'s Family",
                        familyCode, user.getId()));
                return user;
            }

            if (request.getFamilyName() != null && !request.getFamilyName().isBlank()) {
                // No familyCode provided but familyName given: create the family first (generating
                // a fresh unique code), then mark this parent as its creator.
                user = userRepository.save(user); // ensure ID available for createdBy
                user.setFamily(createFamily(request.getFamilyName(),
                        generateUniqueFamilyCode(request.getFamilyName()), user.getId()));
                return user;
            }

            throw new RegistrationException("Either familyCode or familyName is required for parent registration.");
        }

        if (relationship == Relationship.SELF) {
            user.setFamily(null);
            user.setAsChild(Boolean.TRUE.equals(request.getAsChild()) ? Boolean.TRUE : null);
            return user;
        }

        throw new RegistrationException("Invalid relationship type provided.");
    }

    private Family createFamily(String familyName, String familyCode, Integer createdBy) {
        Family family = new Family();
        family.setFamilyName(familyName);
        family.setFamilyCode(familyCode);
        family.setCreatedBy(createdBy);
        return familyRepository.save(family);
    }

    /**
     * Advances an in-progress registration by one onboarding step per newly-supplied piece of info,
     * rather than re-running the whole create flow. Idempotent: if neither applies, the user's
     * current state is returned unchanged rather than treated as an error.
     */
    private User patchOnboardingProgress(User existingUser, RegisterRequest request) {
        boolean changed = false;

        if (request.getPetName() != null && !request.getPetName().isBlank()
                && (existingUser.getPet() == null || !request.getPetName().equals(existingUser.getPet().getPetName()))) {
            Pet pet = petRepository.findByPetName(request.getPetName())
                    .or(() -> petRepository.findByUrl(request.getPetName()))
                    .orElseGet(() -> petRepository.save(Pet.builder()
                            .petName(request.getPetName())
                            .url(request.getPetName())
                            .build()));
            existingUser.setPet(pet);
            existingUser.setOnboardingStep(existingUser.getOnboardingStep() + 1);
            changed = true;
        }

        if (Boolean.TRUE.equals(request.getUnlockPotential())
                && existingUser.getOnboardingStep() < ONBOARDING_STEP_COMPLETE) {
            existingUser.setOnboardingStep(ONBOARDING_STEP_COMPLETE);
            changed = true;
        }

        // The account's very first /register call (the one that creates the User row) is the only
        // other place a password gets stored (see the newly-created-user branch above) - a
        // password submitted on a later, resumed call (e.g. the "Unlock My Potential" step, which
        // carries both unlockPotential and password together) was silently dropped here, leaving
        // UserPassword empty for that account. Login/session-login then 401s with "Incorrect
        // password" forever, since a null stored hash is treated as a wrong password, not a
        // missing one. Only sets it when no row exists yet - this never overwrites a password the
        // user already has.
        if (request.getPassword() != null && !request.getPassword().isEmpty()
                && userPasswordRepository.findByUser(existingUser).isEmpty()) {
            UserPassword userPassword = new UserPassword();
            userPassword.setUser(existingUser);
            userPassword.setPassword(passwordEncoder.encode(request.getPassword()));
            userPasswordRepository.save(userPassword);
        }

        return changed ? userRepository.save(existingUser) : existingUser;
    }

    private void recordCoins(User user, int amount, String type, String description) {
        coinTransactionWriter.save(CoinTransaction.builder()
                .user(user)
                .amount(amount)
                .type(type)
                .timestamp(LocalDateTime.now(java.time.ZoneId.of("Asia/Kolkata")))
                .description(description)
                .build());
    }

    private String generateUniqueAvatarName(String userName) {
        String name;
        int attempts = 0;
        do {
            name = AvatarNameGenerator.generate(userName);
            attempts++;
        } while (avatarRepository.existsByAvatarNameIgnoreCase(name) && attempts < 15);

        if (attempts == 15) {
            throw new RegistrationException("Unable to generate unique avatar name");
        }
        return name;
    }

    private String generateUniqueFamilyCode(String familyName) {
        String code;
        do {
            code = FamilyCodeGenerator.generateFamilyCode(familyName);
        } while (familyRepository.existsByFamilyCode(code));
        return code;
    }

    private String normalizeUserGender(String rawGender) {
        if (rawGender == null || rawGender.isBlank()) {
            return "prefer_not_to_say";
        }
        String normalized = rawGender.trim().toLowerCase(Locale.ROOT);
        if (!ALLOWED_USER_GENDERS.contains(normalized)) {
            throw new RegistrationException("Gender must be one of: male, female, prefer_not_to_say");
        }
        return normalized;
    }

    private Relationship parseRelationship(String raw) {
        try {
            return Relationship.valueOf(raw.toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new RegistrationException("Invalid relationship type provided.");
        }
    }

    // SuperMeBE's new schema (master_genders/master_relationships/master_age_groups) resolves
    // these via fixed IDs matching the seeded rows (see UserGenderIdConverter/
    // UserRelationshipIdConverter/UserAgeGroupIdConverter in com.superme.converter). user_profile
    // is a secondary table on SuperMeBE's User entity but this server's User.java deliberately
    // stays flat (see its class comment), so a signup here must write user_profile itself or
    // SuperMeBE's reads (which only look at user_profile) see this account as having no
    // gender/relationship/age group at all.
    private static final Map<String, Integer> GENDER_MASTER_IDS = Map.of(
            "male", 1, "female", 2, "other", 3, "all", 4, "prefer_not_to_say", 5);
    private static final Map<Relationship, Integer> RELATIONSHIP_MASTER_IDS = Map.of(
            Relationship.CHILD, 1, Relationship.PARENT, 2, Relationship.SELF, 3);
    private static final Map<AgeGroup, Integer> AGE_GROUP_MASTER_IDS = Map.of(
            AgeGroup.BELOW_11, 1, AgeGroup.AGE_11_TO_13, 2, AgeGroup.AGE_14_TO_15, 3,
            AgeGroup.AGE_16_TO_17, 4, AgeGroup.AGE_18_TO_29, 5, AgeGroup.AGE_30_PLUS, 6);

    private void syncUserProfile(User user) {
        Integer genderId = GENDER_MASTER_IDS.get(user.getGender());
        Integer relationshipId = RELATIONSHIP_MASTER_IDS.get(user.getRelationship());
        Integer ageGroupId = AGE_GROUP_MASTER_IDS.get(user.getAgeGroup());
        jdbcTemplate.update(
                "INSERT INTO user_profile (user_id, age, age_group_id, dateOfBirth, email, gender_id, name, phone, relationship_id, username, dobChanged) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0) "
                        + "ON DUPLICATE KEY UPDATE age=VALUES(age), age_group_id=VALUES(age_group_id), dateOfBirth=VALUES(dateOfBirth), "
                        + "email=VALUES(email), gender_id=VALUES(gender_id), name=VALUES(name), phone=VALUES(phone), "
                        + "relationship_id=VALUES(relationship_id), username=VALUES(username)",
                user.getId(), user.getAge(), ageGroupId, Date.valueOf(user.getDateOfBirth()), user.getEmail(),
                genderId, user.getName(), user.getPhone(), relationshipId, user.getUsername());
    }
}
