package com.claimflow.claims.claim;

import com.claimflow.claims.shared.AppUser;
import com.claimflow.claims.shared.AppUserRepository;
import com.claimflow.claims.shared.CurrentUser;
import com.claimflow.claims.shared.Role;
import com.claimflow.claims.shared.SecurityConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The API in jwt mode (module 2). {@code jwt()} from spring-security-test puts an already-verified token
 * into the security context, so these tests cover what happens <em>after</em> signature checking: which
 * claim identifies the user, how roles become authorities, and the 401/403 answers. Signature, issuer,
 * audience and expiry checks are Spring Security's own and are exercised against a real Keycloak in
 * docs/learning/02-auth.md.
 */
@WebMvcTest(controllers = ClaimController.class, properties = "claimflow.auth.mode=jwt")
@Import(SecurityConfig.class)
class ClaimControllerJwtTest {

    static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    static final UUID BEN = UUID.fromString("00000000-0000-0000-0000-000000000011");

    @Autowired MockMvc mvc;

    @MockitoBean ClaimService service;
    @MockitoBean ClaimQueryService queries;
    @MockitoBean AppUserRepository users;
    @MockitoBean JwtDecoder jwtDecoder; // never called: jwt() bypasses decoding

    @BeforeEach
    void knownUsers() {
        user(ALICE, "Alice Tan", Role.CLAIMANT);
        user(BEN, "Ben Lim", Role.OFFICER);
    }

    @Test
    void noTokenIs401WithBearerChallenge() throws Exception {
        mvc.perform(get("/api/v1/claims/mine"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"))
                .andExpect(jsonPath("$.title").value("Unauthenticated"));
        verifyNoInteractions(queries);
    }

    @Test
    void theXUserIdHeaderAloneNoLongerAuthenticates() throws Exception {
        mvc.perform(get("/api/v1/claims/mine").header("X-User-Id", ALICE.toString()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void theSubClaimIdentifiesTheUser() throws Exception {
        when(queries.myClaims(argThat(u -> u.id().equals(ALICE)))).thenReturn(List.of());

        mvc.perform(get("/api/v1/claims/mine").with(jwt().jwt(j -> j.subject(ALICE.toString()))
                        .authorities(new SimpleGrantedAuthority("ROLE_CLAIMANT"))))
                .andExpect(status().isOk());

        verify(queries).myClaims(new CurrentUser(ALICE, "Alice Tan", Role.CLAIMANT));
    }

    @Test
    void aTokenForSomeoneNotInTheAppIs401() throws Exception {
        mvc.perform(get("/api/v1/claims/mine").with(jwt().jwt(j -> j.subject(UUID.randomUUID().toString()))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.startsWith("Unknown user")));
        mvc.perform(get("/api/v1/claims/mine").with(jwt().jwt(j -> j.subject("auth0|abc123"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("The 'sub' claim is not a user id: auth0|abc123"));
    }

    @Test
    void exposureNeedsTheLeadRoleInTheToken() throws Exception {
        mvc.perform(get("/api/v1/metrics/exposure").with(jwt().jwt(j -> j.subject(BEN.toString()))
                        .authorities(new SimpleGrantedAuthority("ROLE_OFFICER"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.title").value("Forbidden"));
    }

    @Test
    void swaggerAndHealthStayPublic() throws Exception {
        // No handler in this slice, so 404 rather than 200, but crucially not 401
        mvc.perform(get("/actuator/health")).andExpect(status().isNotFound());
    }

    private void user(UUID id, String name, Role role) {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        when(user.getName()).thenReturn(name);
        when(user.getRole()).thenReturn(role);
        when(users.findById(id)).thenReturn(Optional.of(user));
    }
}
