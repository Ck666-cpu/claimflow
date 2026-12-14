package com.claimflow.claims.shared;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.SecurityFilterChain;

import java.io.IOException;

/**
 * Who may call what, before a request reaches a controller (module 2, ADR-15).
 *
 * <p>{@code claimflow.auth.mode=jwt} (default): every /api call needs {@code Authorization: Bearer <access token>}.
 * Spring Security checks the token's signature with the identity provider's public keys (jwk-set-uri), its
 * issuer, audience and expiry; {@link CurrentUserArgumentResolver} then maps the user-id claim to an app user.
 * Token roles become authorities ({@code ROLE_LEAD}), used here for coarse URL rules; the services still check
 * the app's own user record for every command, so a token alone never grants more than the database says.
 *
 * <p>{@code claimflow.auth.mode=header}: the original stub (X-User-Id header, ADR-9), kept for tests and the
 * in-browser demo. Never for anything reachable by others.
 */
@Configuration
public class SecurityConfig {

    static final String[] PUBLIC = {
            "/actuator/health/**", "/actuator/info", "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html"
    };

    @Bean
    @ConditionalOnProperty(name = "claimflow.auth.mode", havingValue = "jwt", matchIfMissing = true)
    SecurityFilterChain jwtSecurity(HttpSecurity http, @Value("${claimflow.auth.roles-claim:roles}") String rolesClaim)
            throws Exception {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName(rolesClaim);
        roles.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter authentication = new JwtAuthenticationConverter();
        authentication.setJwtGrantedAuthoritiesConverter(roles);

        return http
                // Tokens travel in a header the browser never adds by itself, so there is no CSRF risk and no session
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(PUBLIC).permitAll()
                        .requestMatchers("/api/v1/metrics/exposure").hasRole("LEAD")
                        .requestMatchers("/api/v1/metrics/**").hasAnyRole("OFFICER", "LEAD")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o
                        .jwt(j -> j.jwtAuthenticationConverter(authentication))
                        .authenticationEntryPoint((req, res, e) -> problem(res, HttpStatus.UNAUTHORIZED, "Unauthenticated",
                                "A valid access token is required (Authorization: Bearer ...): " + e.getMessage()))
                        .accessDeniedHandler((req, res, e) -> problem(res, HttpStatus.FORBIDDEN, "Forbidden",
                                "Your token does not grant access to " + req.getRequestURI())))
                .build();
    }

    @Bean
    @ConditionalOnProperty(name = "claimflow.auth.mode", havingValue = "header")
    SecurityFilterChain headerStubSecurity(HttpSecurity http) throws Exception {
        // The X-User-Id resolver authenticates; Spring Security only stays out of the way
        return http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a.anyRequest().permitAll())
                .build();
    }

    /** Errors from the security filters use the same RFC 9457 body as ApiExceptionHandler. */
    private static void problem(HttpServletResponse res, HttpStatus status, String title, String detail) throws IOException {
        res.setStatus(status.value());
        res.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        if (status == HttpStatus.UNAUTHORIZED) {
            res.setHeader("WWW-Authenticate", "Bearer");
        }
        res.getWriter().write("{\"type\":\"about:blank\",\"title\":\"%s\",\"status\":%d,\"detail\":\"%s\"}"
                .formatted(title, status.value(), detail.replace("\\", "\\\\").replace("\"", "\\\"")));
    }
}
