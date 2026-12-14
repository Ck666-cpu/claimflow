package com.claimflow.notification;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

/**
 * jwt mode (default): /api calls need a valid access token from the same identity provider as claims-service.
 * header mode: the X-User-Id stub. See claims-service SecurityConfig for the reasoning; this service has no
 * roles to check, only "whose notifications".
 */
@Configuration
class SecurityConfig {

    @Bean
    @ConditionalOnProperty(name = "claimflow.auth.mode", havingValue = "jwt", matchIfMissing = true)
    SecurityFilterChain jwtSecurity(HttpSecurity http) throws Exception {
        return http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/actuator/health/**", "/actuator/info", "/v3/api-docs/**", "/swagger-ui/**",
                                "/swagger-ui.html").permitAll()
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o.jwt(j -> { })
                        .authenticationEntryPoint((req, res, e) -> {
                            res.setStatus(401);
                            res.setHeader("WWW-Authenticate", "Bearer");
                            res.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
                            res.getWriter().write("{\"type\":\"about:blank\",\"title\":\"Unauthenticated\",\"status\":401,"
                                    + "\"detail\":\"A valid access token is required (Authorization: Bearer ...)\"}");
                        }))
                .build();
    }

    @Bean
    @ConditionalOnProperty(name = "claimflow.auth.mode", havingValue = "header")
    SecurityFilterChain headerStubSecurity(HttpSecurity http) throws Exception {
        return http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a.anyRequest().permitAll())
                .build();
    }
}
