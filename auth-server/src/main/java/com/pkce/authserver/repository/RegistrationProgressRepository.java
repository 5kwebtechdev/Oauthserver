package com.pkce.authserver.repository;

import com.pkce.authserver.entity.RegistrationProgress;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface RegistrationProgressRepository extends JpaRepository<RegistrationProgress, String> {

    Optional<RegistrationProgress> findByEmail(String email);
}
