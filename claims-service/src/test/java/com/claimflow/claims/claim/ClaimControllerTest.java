package com.claimflow.claims.claim;

import com.claimflow.claims.claim.ClaimDtos.ClaimDetail;
import com.claimflow.claims.claim.ClaimDtos.SubmitResult;
import com.claimflow.claims.shared.AppUser;
import com.claimflow.claims.shared.AppUserRepository;
import com.claimflow.claims.shared.ForbiddenException;
import com.claimflow.claims.shared.NotFoundException;
import com.claimflow.claims.shared.Role;
import com.claimflow.claims.shared.SecurityConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Web slice test: only the MVC layer starts (ClaimController, ApiExceptionHandler, the X-User-Id
 * resolver) in header mode. The services are Mockito mocks, so these tests pin down the HTTP contract alone:
 * status codes, Location header, RFC 9457 problem bodies, bean validation. No database, no Kafka:
 * they run in milliseconds with plain `mvn test`.
 */
@WebMvcTest(controllers = ClaimController.class, properties = "claimflow.auth.mode=header")
@Import(SecurityConfig.class)
class ClaimControllerTest {

    static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    static final UUID BEN = UUID.fromString("00000000-0000-0000-0000-000000000011");
    static final UUID CLAIM = UUID.fromString("10000000-0000-0000-0000-000000000099");

    static final String VALID_SUBMIT = """
            {"type":"MOTOR","marketCode":"SG","policyNumber":"POL-1","incidentDate":"2026-12-01",
             "description":"Dent","claimedAmount":500.00}
            """;

    @Autowired MockMvc mvc;

    @MockitoBean ClaimService service;
    @MockitoBean ClaimQueryService queries;
    @MockitoBean AppUserRepository users;

    @BeforeEach
    void knownUsers() {
        user(ALICE, "Alice Tan", Role.CLAIMANT);
        user(BEN, "Ben Lim", Role.OFFICER);
    }

    // ---------------------------------------------------------------- authentication stub

    @Test
    void missingUserHeaderIs401ProblemDetail() throws Exception {
        mvc.perform(get("/api/v1/claims/mine"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("Content-Type", MediaType.APPLICATION_PROBLEM_JSON_VALUE))
                .andExpect(jsonPath("$.title").value("Unauthenticated"))
                .andExpect(jsonPath("$.detail").value("Missing X-User-Id header"));
        verifyNoInteractions(queries);
    }

    @Test
    void unknownOrMalformedUserIs401() throws Exception {
        mvc.perform(get("/api/v1/claims/mine").header("X-User-Id", "not-a-uuid"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("X-User-Id is not a valid UUID"));
        mvc.perform(get("/api/v1/claims/mine").header("X-User-Id", UUID.randomUUID().toString()))
                .andExpect(status().isUnauthorized());
    }

    // ---------------------------------------------------------------- submit

    @Test
    void newClaimIs201WithLocation() throws Exception {
        when(service.submit(any(), any(), eq("key-1"))).thenReturn(new SubmitResult(detail(), true));

        mvc.perform(post("/api/v1/claims").header("X-User-Id", ALICE.toString()).header("Idempotency-Key", "key-1")
                        .contentType(MediaType.APPLICATION_JSON).content(VALID_SUBMIT))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "http://localhost/api/v1/claims/" + CLAIM))
                .andExpect(jsonPath("$.referenceNo").value("CLM-000099"));
    }

    @Test
    void idempotentReplayIs200WithoutLocation() throws Exception {
        when(service.submit(any(), any(), eq("key-1"))).thenReturn(new SubmitResult(detail(), false));

        mvc.perform(post("/api/v1/claims").header("X-User-Id", ALICE.toString()).header("Idempotency-Key", "key-1")
                        .contentType(MediaType.APPLICATION_JSON).content(VALID_SUBMIT))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("Location"));
    }

    @Test
    void invalidBodyIs400WithOneErrorPerField() throws Exception {
        mvc.perform(post("/api/v1/claims").header("X-User-Id", ALICE.toString())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"type":"MOTOR","marketCode":"SGP","policyNumber":"","incidentDate":"2999-01-01","claimedAmount":0}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Validation failed"))
                .andExpect(jsonPath("$.errors[*].field").value(org.hamcrest.Matchers.containsInAnyOrder(
                        "claimedAmount", "description", "incidentDate", "marketCode", "policyNumber")));
        verifyNoInteractions(service);
    }

    // ---------------------------------------------------------------- domain errors become HTTP statuses

    @Test
    void staleVersionIs409() throws Exception {
        when(service.settle(any(), eq(CLAIM), any())).thenThrow(new StaleClaimException(3, 4));

        mvc.perform(post("/api/v1/claims/{id}/settle", CLAIM).header("X-User-Id", BEN.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"version\":3}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.title").value("Conflict"))
                .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString("expected version 3")));
    }

    @Test
    void illegalTransitionIs409() throws Exception {
        when(service.settle(any(), eq(CLAIM), any()))
                .thenThrow(new InvalidTransitionException(ClaimStatus.SUBMITTED, ClaimStatus.SETTLED));

        mvc.perform(post("/api/v1/claims/{id}/settle", CLAIM).header("X-User-Id", BEN.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("Cannot move a claim from SUBMITTED to SETTLED"));
    }

    @Test
    void forbiddenAndNotFoundKeepTheirStatus() throws Exception {
        when(service.settle(any(), eq(CLAIM), any())).thenThrow(new ForbiddenException("Claim is not assigned to you"));
        mvc.perform(post("/api/v1/claims/{id}/settle", CLAIM).header("X-User-Id", BEN.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                .andExpect(status().isForbidden());

        when(queries.detail(eq(CLAIM), any())).thenThrow(new NotFoundException("Claim " + CLAIM + " not found"));
        mvc.perform(get("/api/v1/claims/{id}", CLAIM).header("X-User-Id", ALICE.toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.title").value("Not found"));
    }

    @Test
    void commandWithoutVersionIs400() throws Exception {
        mvc.perform(post("/api/v1/claims/{id}/settle", CLAIM).header("X-User-Id", BEN.toString())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("version"));
        verifyNoInteractions(service);
    }

    @Test
    void searchPassesQueryParametersThrough() throws Exception {
        when(queries.search(any(), eq(true), eq(null), eq(null))).thenReturn(List.of());

        mvc.perform(get("/api/v1/claims").param("unassigned", "true").header("X-User-Id", BEN.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray());
    }

    // ---------------------------------------------------------------- helpers

    private void user(UUID id, String name, Role role) {
        AppUser user = mock(AppUser.class);
        when(user.getId()).thenReturn(id);
        when(user.getName()).thenReturn(name);
        when(user.getRole()).thenReturn(role);
        when(users.findById(id)).thenReturn(Optional.of(user));
    }

    private static ClaimDetail detail() {
        Instant now = Instant.parse("2026-12-01T10:00:00Z");
        return new ClaimDetail(CLAIM, "CLM-000099", ClaimType.MOTOR, "SG", "SGD", "POL-1", LocalDate.parse("2026-12-01"),
                "Dent", new BigDecimal("500.00"), null, null, ClaimStatus.SUBMITTED, null, ALICE, null,
                now, null, null, now, 0, false, Set.of(ClaimStatus.UNDER_REVIEW, ClaimStatus.WITHDRAWN), 0,
                List.of(), List.of());
    }
}
