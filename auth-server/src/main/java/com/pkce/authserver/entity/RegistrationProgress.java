package com.pkce.authserver.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/**
 * One row per email going through signup, tracking {@link RegistrationStatus} end to end -
 * OTP_SENT and OTP_VERIFIED happen before a real User row can exist (name/dateOfBirth/gender/
 * relationship are NOT NULL on the live User/user_profile tables with no default, so there is
 * nothing to write there yet), so this is a separate table rather than a column on User.
 * Keyed by email (normalized lowercase) rather than user_id for exactly that reason.
 */
@Entity
@Table(name = "registration_progress")
@Getter
@Setter
@NoArgsConstructor
public class RegistrationProgress {

    @Id
    @Column(name = "email")
    private String email;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 32)
    private RegistrationStatus status;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
