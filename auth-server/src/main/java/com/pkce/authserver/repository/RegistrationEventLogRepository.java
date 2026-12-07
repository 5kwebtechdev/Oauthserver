package com.pkce.authserver.repository;

import com.pkce.authserver.superme.model.RegistrationEventLog;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RegistrationEventLogRepository extends JpaRepository<RegistrationEventLog, Long> {
}
