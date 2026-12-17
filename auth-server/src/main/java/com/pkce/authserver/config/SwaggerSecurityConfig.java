package com.pkce.authserver.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.Customizer;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Protects Swagger UI / OpenAPI docs with HTTP Basic auth. Scoped narrowly via
 * securityMatcher so it only intercepts these paths, leaving DefaultSecurityConfig's
 * catch-all chain (@Order(3)) and the other ordered chains (0,1,2) untouched for
 * everything else. @Order(2) here is fine alongside AdminApiSecurityConfig's own
 * @Order(2): their securityMatcher path sets don't overlap.
 *
 * Credentials come from SWAGGER_USERNAME/SWAGGER_PASSWORD (env-file only, never committed).
 */
@Configuration
public class SwaggerSecurityConfig {

    @Value("${swagger.username}")
    private String swaggerUsername;

    @Value("${swagger.password}")
    private String swaggerPassword;

    @Bean
    @Order(2)
    public SecurityFilterChain swaggerSecurityFilterChain(HttpSecurity http) throws Exception {
        UserDetails swaggerUser = User.withUsername(swaggerUsername)
                .password("{noop}" + swaggerPassword)
                .roles("SWAGGER")
                .build();
        InMemoryUserDetailsManager swaggerUserDetailsManager = new InMemoryUserDetailsManager(swaggerUser);

        http
                .securityMatcher(
                        "/swagger-ui.html",
                        "/swagger-ui/**",
                        "/v3/api-docs/**",
                        "/v3/api-docs.yaml",
                        "/swagger-resources/**",
                        "/webjars/**"
                )
                .csrf(AbstractHttpConfigurer::disable)
                .userDetailsService(swaggerUserDetailsManager)
                .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
                .httpBasic(Customizer.withDefaults());

        return http.build();
    }
}
