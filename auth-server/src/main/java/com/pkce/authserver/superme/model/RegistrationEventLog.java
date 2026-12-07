package com.pkce.authserver.superme.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Maps SuperMeBE's registration_event_log table - owned and created (ddl-auto=update) by that app,
 * read/written here via plain JPA with no Flyway migration, exactly the same pattern already used
 * for their User/Family/Avatar/Pet tables (see the "superme" package convention: this app's own
 * tables go through db/migration, tables other apps own are only ever mapped, never created or
 * altered from here - see db/migration/V2's comment for why).
 *
 * Google sign-up/login writes here with source="GOOGLE_OAUTH"; SuperMeBE's own OTP-based
 * registration flow writes the same table with source="BACKEND_OTP" - a single query by
 * identifier (email/phone) across both gives the full onboarding timeline regardless of which
 * service the user actually went through.
 */
@Entity
@Table(name = "registration_event_log")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RegistrationEventLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id")
    private Long id;

    @Column(name = "identifier", nullable = false, length = 255)
    private String identifier;

    @Column(name = "source", nullable = false, length = 32)
    private String source;

    @Column(name = "step", nullable = false, length = 64)
    private String step;

    @Column(name = "success", nullable = false)
    private boolean success;

    @Column(name = "message", length = 500)
    private String message;

    @Column(name = "payload", columnDefinition = "TEXT")
    private String payload;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;
}
