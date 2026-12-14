package com.claimflow.claims.claim;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * JPA slice test: only the persistence layer starts (entities, repositories, Flyway), against a real
 * Postgres in a container, so the derived queries, the native sequence query, the cascades and
 * {@code @Version} are checked on the same SQL dialect as production. An in-memory H2 would hide
 * Postgres-specific behaviour (sequences, timestamptz), which is why the test database is not replaced.
 * Each test runs in a transaction that is rolled back, so the Flyway seed is the same for every test.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class ClaimRepositoryIT {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    static final UUID BEN = UUID.fromString("00000000-0000-0000-0000-000000000011");
    static final UUID CLM_3 = UUID.fromString("10000000-0000-0000-0000-000000000003");

    @Autowired ClaimRepository claims;
    @Autowired MarketRepository markets;
    @Autowired TestEntityManager em;
    @Autowired JdbcClient jdbc;

    @Test
    void workQueueIsUnassignedSubmittedClaimsOldestFirst() {
        assertThat(claims.findByStatusAndAssigneeIdIsNullOrderBySubmittedAtAsc(ClaimStatus.SUBMITTED))
                .extracting(Claim::getReferenceNo)
                .containsExactly("CLM-000002", "CLM-000001");
    }

    @Test
    void officerListFiltersByAssigneeAndStatus() {
        assertThat(claims.findByAssigneeIdAndStatusInOrderBySubmittedAtAsc(BEN, ClaimStatus.OPEN))
                .extracting(Claim::getReferenceNo)
                .containsExactly("CLM-000005", "CLM-000003"); // CLM-000007 is Ben's too, but rejected

        assertThat(claims.findByAssigneeIdAndStatusInOrderBySubmittedAtAsc(BEN, EnumSet.of(ClaimStatus.REJECTED)))
                .extracting(Claim::getReferenceNo)
                .containsExactly("CLM-000007");
    }

    @Test
    void claimantSeesOwnClaimsNewestFirst() {
        assertThat(claims.findByClaimantIdOrderBySubmittedAtDesc(ALICE))
                .extracting(Claim::getReferenceNo)
                .containsExactly("CLM-000001", "CLM-000003", "CLM-000005", "CLM-000007");
    }

    @Test
    void referenceNumbersComeFromAPostgresSequence() {
        long first = claims.nextReferenceNumber();
        assertThat(claims.nextReferenceNumber()).isEqualTo(first + 1);
    }

    @Test
    void savingAClaimCascadesItsHistoryAndInformationRequests() {
        Market sg = markets.findById("SG").orElseThrow();
        Instant now = Instant.parse("2026-12-01T10:00:00Z");
        Claim claim = Claim.submit(UUID.randomUUID(), "CLM-900001", ClaimType.MOTOR, sg, "POL-1",
                LocalDate.parse("2026-11-30"), "Dent in door", new BigDecimal("500.00"), ALICE, now);
        claim.assign(BEN, BEN, now.plusSeconds(60));
        claim.requestInformation("Photos please", BEN, now.plusSeconds(120));
        claims.saveAndFlush(claim);
        em.clear(); // force the next read to come from the database, not the persistence context

        Claim reloaded = claims.findById(claim.getId()).orElseThrow();
        assertThat(reloaded.getHistory()).extracting(StatusHistoryEntry::getToStatus)
                .containsExactly(ClaimStatus.SUBMITTED, ClaimStatus.UNDER_REVIEW, ClaimStatus.INFO_REQUESTED);
        assertThat(reloaded.getInformationRequests()).singleElement()
                .satisfies(r -> assertThat(r.getQuestion()).isEqualTo("Photos please"));
        assertThat(reloaded.getClaimedAmount()).isEqualByComparingTo("500.00");
        assertThat(reloaded.getCurrency()).isEqualTo("SGD");
    }

    @Test
    void versionIsBumpedOnEveryUpdate() {
        Claim claim = claims.findById(CLM_3).orElseThrow();
        long before = claim.getVersion();

        claim.changeReserve(new BigDecimal("4000.00"), BEN, Instant.now());
        claims.saveAndFlush(claim);

        assertThat(claim.getVersion()).isEqualTo(before + 1);
    }

    @Test
    void aStaleCopyCannotOverwriteANewerVersion() {
        Claim stale = claims.findById(CLM_3).orElseThrow(); // holds the version it was read with

        // Someone else updates the row in the meantime (another officer, another transaction).
        // Hibernate's UPDATE ... WHERE id = ? AND version = ? then matches no row.
        jdbc.sql("update claims set version = version + 1 where id = :id").param("id", CLM_3).update();

        stale.changeReserve(new BigDecimal("1.00"), BEN, Instant.now());
        assertThatThrownBy(() -> claims.saveAndFlush(stale))
                .isInstanceOf(ObjectOptimisticLockingFailureException.class);
    }
}
