package com.pkce.authserver.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;

/**
 * A dedicated, timeout-bounded RestClient.Builder for TurnstileVerificationService's outbound
 * call to Cloudflare - without a bound read timeout, an unreachable/slow siteverify endpoint
 * could hang a request thread indefinitely. Deliberately its own named bean rather than a
 * RestClientCustomizer applied to the app's shared default RestClient.Builder: other things in
 * this app (e.g. redirect-following HTTP calls exercised by PkceAuthorizationFlowTest) depend on
 * that default builder's stock behavior, which this must not change.
 */
@Configuration
public class RestClientTimeoutConfig {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(5);

    @Bean
    public RestClient.Builder turnstileRestClientBuilder() {
        HttpClient jdkClient = HttpClient.newBuilder()
                .connectTimeout(CONNECT_TIMEOUT)
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(jdkClient);
        requestFactory.setReadTimeout(READ_TIMEOUT);
        return RestClient.builder().requestFactory(requestFactory);
    }
}
