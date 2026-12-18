package com.pkce.authserver.config;

import com.pkce.authserver.security.AdminLoginContextFilter;
import com.pkce.authserver.security.RateLimitFilter;
import com.pkce.authserver.security.TurnstileLoginFilter;
import com.pkce.authserver.service.SecurityEventService;
import com.pkce.authserver.service.TurnstileVerificationService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandlerImpl;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.LoginUrlAuthenticationEntryPoint;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.util.matcher.AntPathRequestMatcher;
import org.springframework.security.web.util.matcher.AnyRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.http.HttpStatus;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

@Configuration
@EnableConfigurationProperties({RateLimitProperties.class, AccountLockoutProperties.class, TurnstileProperties.class,
        SupermeProperties.class})
public class DefaultSecurityConfig {

    @Value("${app.security.cors.allowed-origins}")
    private String allowedOrigin;

    @Value("${app.frontend.base-url}")
    private String frontendBaseUrl;

    @Value("${app.frontend.admin-client-id:}")
    private String adminClientId;
    @Value("${app.frontend.admin-dev-client-id:}")
    private String adminDevClientId;
    @Value("${app.frontend.apk-dev-client-id:}")
    private String apkDevClientId;
    @Value("${app.frontend.android-dev-client-id:}")
    private String androidDevClientId;

    // Was hardcoded to the prod domain - see FriendlyErrorController for the same issue
    // and fix. Each environment supplies its own value via AUTH_SERVER_LOGIN_URL.
    @Value("${app.security.login-url:https://authprod.supermeapp.com/login}")
    private String loginUrl = "https://authprod.supermeapp.com/login";

    /**
     * Keep the DEV Android Google security page outside the authorization-server and
     * catch-all login chains. This flow starts before Android has any auth-server
     * session, so these browser routes must be reachable anonymously. The POST still
     * uses Spring's normal session CSRF protection; Turnstile is independently
     * verified by the controller before a transaction can become a ticket.
     */
    @Bean
    @Order(0)
    public SecurityFilterChain androidDevGoogleSecurityPageChain(HttpSecurity http) throws Exception {
        http.securityMatcher(new OrRequestMatcher(
                        new AntPathRequestMatcher("/android-dev/google-security"),
                        new AntPathRequestMatcher("/android-dev/google-security/complete")))
                .authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                .exceptionHandling(exceptions -> exceptions.authenticationEntryPoint(
                        new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)));
        return http.build();
    }

    /**
     * Catch-all chain: the login form shown mid-authorization-code-flow, the (demo-only)
     * password-reset API called directly by the Angular app, and anything else outside
     * the OAuth2/OIDC endpoint set handled by AuthorizationServerConfig and the
     * Bearer-token-protected /api/admin/** set handled by AdminApiSecurityConfig.
     */
    @Bean
    @Order(3)
    public SecurityFilterChain defaultSecurityFilterChain(HttpSecurity http, RateLimitFilter rateLimitFilter,
                                                            TurnstileLoginFilter turnstileLoginFilter,
                                                            AdminLoginContextFilter adminLoginContextFilter)
            throws Exception {
        http
                .authorizeHttpRequests((authorize) -> authorize
                        // The auth-server root is a public hand-off to the app, and the login
                        // controller must be reachable for /login?logout to finish at the app
                        // landing page after another tab invalidates this browser session.
                        .requestMatchers("/", "/login").permitAll()
                        .requestMatchers("/error").permitAll()
                        // Swagger UI/OpenAPI docs - the dedicated securityMatcher chain that used
                        // to cover these (SwaggerSecurityConfig) was removed, so with nothing here
                        // they fall through to this chain's formLogin and redirect to /login.
                        .requestMatchers("/swagger-ui.html", "/swagger-ui/**",
                                "/v3/api-docs/**", "/v3/api-docs.yaml",
                                "/swagger-resources/**", "/webjars/**").permitAll()
                        // Selected from the saved OAuth client by LoginPageController.
                        .requestMatchers("/apklogin", "/adminlogin").permitAll()
                        // The Android DEV Google security check is a separate hosted flow;
                        // its callback form is protected by the session CSRF token rendered in
                        // the page and its Turnstile token is verified server-side.
                        .requestMatchers("/android-dev/google-security", "/android-dev/google-security/complete").permitAll()
                        // Admin panel's own, dedicated logout endpoint - see AdminLogoutController.
                        // Deliberately separate from /connect/logout (shared with the APK/web app).
                        .requestMatchers("/adminlogout").permitAll()
                        // Mobile/web app's own, dedicated logout endpoint - see ApkLogoutController.
                        // Deliberately separate from /connect/logout's strict validation.
                        .requestMatchers("/apklogout", "/android-dev-logout").permitAll()
                        // REST logout for a client sending its own access token directly - see
                        // UserLogoutController. The access token itself is the caller's proof;
                        // this endpoint only ever revokes the exact token presented.
                        .requestMatchers("/api/auth/logout").permitAll()
                        // Chrome DevTools auto-probes this on any site with DevTools
                        // open; harmless, but left unauthenticated it would otherwise
                        // get cached as the "saved request" and could hijack the
                        // post-login redirect target instead of the real one.
                        .requestMatchers("/.well-known/appspecific/**").permitAll()
                        .requestMatchers("/api/auth/forgot-password/**").permitAll()
                        .requestMatchers("/api/auth/google-login").permitAll()
                        .requestMatchers("/api/auth/handoff-login").permitAll()
                        .requestMatchers("/api/auth/google-signup-handoff").permitAll()
                        .requestMatchers("/api/auth/login-session").permitAll()
                        .requestMatchers("/api/auth/continue-with-email/**").permitAll()
                        // Registration is open by necessity - the caller has no account yet. It
                        // still has to prove ownership of the email inside the request body (an
                        // emailed OTP or a Google ID token), see RegisterController.
                                                .requestMatchers("/api/auth/register", "/api/auth/register/**").permitAll()
                        // SuperMeBE-compatible API (ARCHITECTURE.md section 20): the SuperMeApp
                        // frontend calls these unauthenticated, exactly as it does against their
                        // server. Each one does its own verification - an OTP for register, a
                        // password for login.
                        .requestMatchers("/v1/**").permitAll()
                        .anyRequest().authenticated()
                )
                .cors((cors) -> cors.configurationSource(corsConfigurationSource()))
                // These APIs are called by the Angular SPA via fetch/XHR, which never
                // sees this server's CSRF cookie - same reasoning as the OAuth2 token
                // endpoint in AuthorizationServerConfig.
                .csrf((csrf) -> csrf.ignoringRequestMatchers(
                        "/api/auth/forgot-password/**", "/api/auth/google-login", "/api/auth/handoff-login",
                        "/api/auth/google-signup-handoff",
                        "/api/auth/continue-with-email/**", "/api/auth/register", "/api/auth/register/**",
                        "/api/auth/logout",
                        "/v1/**"))
                .formLogin((form) -> form.loginPage("/login")
                        // Preserve saved OAuth requests; direct logins return to the frontend.
                        .defaultSuccessUrl(frontendBaseUrl, false)
                        .permitAll())
                // formLogin() above registers "/login" as the AuthenticationEntryPoint for the
                // WHOLE chain, including /v1/**. If anything inside the compat API (e.g.
                // SupermeAuthCompatController's session-login) throws an AuthenticationException,
                // ExceptionTranslationFilter would otherwise 302-redirect that XHR to /login - a
                // path with no CORS headers registered below - so the browser blocks it as a CORS
                // error instead of surfacing the real error. The compat API is called by fetch/XHR,
                // which can't follow a redirect into a login page anyway, so give it a plain 401
                // (covered by the "/v1/**" CORS config) instead of the redirect.
                //
                // Both mappings are registered explicitly here, /v1/** first: when
                // ExceptionHandlingConfigurer has more than one defaultAuthenticationEntryPointFor
                // mapping, requests that don't match ANY of them fall back to whichever mapping was
                // inserted FIRST - not necessarily formLogin's. Registering the catch-all
                // (AnyRequestMatcher, same loginPage("/login") formLogin uses) ourselves, after the
                // /v1/** one, keeps that catch-all as the real default for every other request
                // (e.g. a plain "GET /") while /v1/** still wins its own, more specific match.
                .exceptionHandling(exceptions -> exceptions
                        // A login form can outlive its server session in another tab. If
                        // that stale form is submitted, CSRF rejects it before formLogin
                        // runs. Send the browser to a fresh sign-in page instead of the
                        // default bare 403; all other denied requests keep normal handling.
                        .accessDeniedHandler((request, response, denied) -> {
                            if ("POST".equalsIgnoreCase(request.getMethod())
                                    && "/login".equals(request.getServletPath())) {
                                response.sendRedirect(loginUrl);
                            } else {
                                new AccessDeniedHandlerImpl().handle(request, response, denied);
                            }
                        })
                        .defaultAuthenticationEntryPointFor(
                                new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED),
                                new AntPathRequestMatcher("/v1/**"))
                        .defaultAuthenticationEntryPointFor(
                                forwardedAwareLoginEntryPoint(),
                                AnyRequestMatcher.INSTANCE))
                // ----- RATE LIMITING CODE: wired in before Turnstile -----
                // Cheapest check first: in-memory rate limit before the Turnstile filter's
                // outbound call to Cloudflare, so a flood gets rejected without paying for
                // a network round trip on every single request.
                .addFilterBefore(turnstileLoginFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(rateLimitFilter, TurnstileLoginFilter.class)
                // Must run before UsernamePasswordAuthenticationFilter (which triggers
                // AppUserDetailsService.loadUserByUsername) so the admin-vs-not context is
                // set before authentication happens - see AdminLoginContextFilter's Javadoc.
                .addFilterBefore(adminLoginContextFilter, RateLimitFilter.class);

        return http.build();
    }

    // Replaces plain "new LoginUrlAuthenticationEntryPoint("/login")": that class builds its
    // redirect via the servlet container's own scheme/host resolution, which is supposed to be
    // forwarded-header-aware via server.forward-headers-strategy=framework but confirmed live
    // still came back as http:// on /oauth2/authorize behind the gateway, while an explicit
    // X-Forwarded-Proto/Host build (same approach LoginPageController.redirectToLoginPage uses)
    // was correctly https://. Falls back to a plain context-relative redirect when accessed
    // directly, with no proxy in front - unaffected either way.
    private org.springframework.security.web.AuthenticationEntryPoint forwardedAwareLoginEntryPoint() {
        return (request, response, authException) -> {
            String relativeTarget = request.getContextPath() + "/login";
            String forwardedProto = request.getHeader("X-Forwarded-Proto");
            String forwardedHost = request.getHeader("X-Forwarded-Host");
            String target = (forwardedProto != null && forwardedHost != null)
                    ? forwardedProto + "://" + forwardedHost + relativeTarget
                    : relativeTarget;
            response.sendRedirect(response.encodeRedirectURL(target));
        };
    }

    private CorsConfigurationSource corsConfigurationSource() {
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();

        CorsConfiguration statelessConfig = new CorsConfiguration();
        statelessConfig.setAllowedOrigins(java.util.Arrays.stream(allowedOrigin.split(",")).map(String::trim).filter(origin -> !origin.isEmpty()).toList());
        statelessConfig.setAllowedMethods(List.of("GET", "POST", "OPTIONS"));
        statelessConfig.setAllowedHeaders(List.of("*"));
        statelessConfig.setAllowCredentials(false);
        // OPTIONS may be handled by the default chain rather than the OAuth
        // endpoint matcher, so token preflights need the same origin allowlist.
        source.registerCorsConfiguration("/oauth2/**", statelessConfig);
        source.registerCorsConfiguration("/.well-known/**", statelessConfig);
        source.registerCorsConfiguration("/api/auth/forgot-password/**", statelessConfig);

        // This endpoint sets the session cookie that carries the user's login state into
        // the subsequent /oauth2/authorize redirect, so the browser must be allowed to
        // both send and store it on this cross-origin XHR - allowCredentials(true), which
        // requires a literal origin here rather than "*".
        CorsConfiguration credentialedConfig = new CorsConfiguration();
        credentialedConfig.setAllowedOrigins(java.util.Arrays.stream(allowedOrigin.split(",")).map(String::trim).filter(origin -> !origin.isEmpty()).toList());
        credentialedConfig.setAllowedMethods(List.of("POST", "OPTIONS"));
        credentialedConfig.setAllowedHeaders(List.of("*"));
        credentialedConfig.setAllowCredentials(true);
        source.registerCorsConfiguration("/api/auth/google-login", credentialedConfig);
        // Sets the session cookie the handoff relies on, so the browser must be allowed to store it.
        source.registerCorsConfiguration("/api/auth/handoff-login", credentialedConfig);
        source.registerCorsConfiguration("/api/auth/google-signup-handoff", statelessConfig);
        source.registerCorsConfiguration("/api/auth/continue-with-email/**", credentialedConfig);
        source.registerCorsConfiguration("/api/auth/register", credentialedConfig);
        source.registerCorsConfiguration("/api/auth/register/**", credentialedConfig);

        // The compat API is consumed by the SuperMeApp frontend as a plain JSON API - it carries a
        // Bearer token rather than this server's session cookie, so it needs GET as well as POST
        // and no credentialed-origin restriction beyond the configured one.
        CorsConfiguration compatConfig = new CorsConfiguration();
        compatConfig.setAllowedOrigins(java.util.Arrays.stream(allowedOrigin.split(",")).map(String::trim).filter(origin -> !origin.isEmpty()).toList());
        compatConfig.setAllowedMethods(List.of("GET", "POST", "OPTIONS"));
        compatConfig.setAllowedHeaders(List.of("*"));
        compatConfig.setAllowCredentials(true);
        source.registerCorsConfiguration("/v1/**", compatConfig);

        return source;
    }

    // ----- RATE LIMITING CODE: bean definition -----
    @Bean
    public RateLimitFilter rateLimitFilter(RateLimitProperties properties, SecurityEventService securityEventService) {
        return new RateLimitFilter(properties, securityEventService);
    }

    @Bean
    public TurnstileLoginFilter turnstileLoginFilter(TurnstileVerificationService turnstileVerificationService,
                                                       SecurityEventService securityEventService) {
        return new TurnstileLoginFilter(turnstileVerificationService, securityEventService);
    }

    @Bean
    public AdminLoginContextFilter adminLoginContextFilter() {
        return new AdminLoginContextFilter(adminClientId, adminDevClientId,
                apkDevClientId, androidDevClientId);
    }

    /**
     * Prevent Spring Boot from auto-registering RateLimitFilter as a plain servlet
     * filter (it would then run a second time, outside Spring Security's chain, on
     * every request). It is wired into the security chains explicitly instead.
     */
    @Bean
    public FilterRegistrationBean<RateLimitFilter> rateLimitFilterRegistration(RateLimitFilter rateLimitFilter) {
        FilterRegistrationBean<RateLimitFilter> registration = new FilterRegistrationBean<>(rateLimitFilter);
        registration.setEnabled(false);
        return registration;
    }

    /** Same reasoning as rateLimitFilterRegistration above - wired into the chain explicitly. */
    @Bean
    public FilterRegistrationBean<AdminLoginContextFilter> adminLoginContextFilterRegistration(
            AdminLoginContextFilter adminLoginContextFilter) {
        FilterRegistrationBean<AdminLoginContextFilter> registration = new FilterRegistrationBean<>(adminLoginContextFilter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }
}
