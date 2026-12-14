package com.claimflow.notification;

import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.kafka.core.KafkaTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * End to end through real infrastructure: a real Kafka broker and a real Postgres in containers, the
 * real listener, error handler and repository. Proves the two delivery guarantees docs/events.md promises:
 * a redelivered event creates one notification (dedupe on eventId), and a record that cannot be parsed
 * goes to claims.events.DLT instead of blocking its partition.
 */
@SpringBootTest
@Testcontainers
class NotificationFlowIT {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    @Container
    @ServiceConnection
    static KafkaContainer kafka = new KafkaContainer("apache/kafka:4.1.0");

    static final String TOPIC = "claims.events";
    static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-000000000001");

    @Autowired KafkaTemplate<String, String> kafkaTemplate;
    @Autowired NotificationRepository notifications;

    @Test
    void aRedeliveredEventCreatesOneNotification() throws Exception {
        UUID claimId = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();
        String event = """
                {"eventId":"%s","eventType":"ClaimApproved","schemaVersion":1,"claimId":"%s",
                 "referenceNo":"CLM-000123","claimantId":"%s","actorId":"00000000-0000-0000-0000-000000000011",
                 "occurredAt":"%s","payload":{"currency":"SGD","approvedAmount":"450.00"},"someFutureField":true}
                """.formatted(eventId, claimId, ALICE, Instant.now());

        // At-least-once delivery: the same event arrives twice
        kafkaTemplate.send(TOPIC, claimId.toString(), event).get();
        kafkaTemplate.send(TOPIC, claimId.toString(), event).get();

        List<Notification> stored = waitFor(() -> notifications.findByUserIdOrderByCreatedAtDesc(ALICE).stream()
                .filter(n -> n.getClaimId().equals(claimId)).toList(), list -> !list.isEmpty());
        Thread.sleep(1500); // give the duplicate time to be processed (and skipped)

        assertThat(notifications.findByUserIdOrderByCreatedAtDesc(ALICE).stream()
                .filter(n -> n.getClaimId().equals(claimId)))
                .singleElement()
                .satisfies(n -> assertThat(n.getMessage()).isEqualTo("Claim CLM-000123 was approved for SGD 450.00."));
        assertThat(stored).hasSize(1);
    }

    @Test
    void aPoisonRecordGoesToTheDeadLetterTopicAndTheNextRecordStillArrives() throws Exception {
        String key = UUID.randomUUID().toString();
        kafkaTemplate.send(TOPIC, key, "this is not json").get();

        // The partition is not blocked: a valid event sent after the poison record is still handled
        UUID claimId = UUID.randomUUID();
        kafkaTemplate.send(TOPIC, key, """
                {"eventId":"%s","eventType":"ClaimSettled","schemaVersion":1,"claimId":"%s","referenceNo":"CLM-000124",
                 "claimantId":"%s","actorId":"%s","occurredAt":"%s","payload":{}}
                """.formatted(UUID.randomUUID(), claimId, ALICE, ALICE, Instant.now())).get();

        waitFor(() -> notifications.findByUserIdOrderByCreatedAtDesc(ALICE).stream()
                .anyMatch(n -> n.getClaimId().equals(claimId)), found -> found);

        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(Map.of(
                ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, kafka.getBootstrapServers(),
                ConsumerConfig.GROUP_ID_CONFIG, "dlt-reader-" + UUID.randomUUID(),
                ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest",
                ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class,
                ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class))) {
            consumer.subscribe(List.of(TOPIC + ".DLT"));
            List<ConsumerRecord<String, String>> dead = new ArrayList<>();
            long deadline = System.currentTimeMillis() + 20_000;
            while (dead.stream().noneMatch(r -> key.equals(r.key())) && System.currentTimeMillis() < deadline) {
                consumer.poll(Duration.ofMillis(500)).forEach(dead::add);
            }
            assertThat(dead).filteredOn(r -> key.equals(r.key()))
                    .singleElement()
                    .satisfies(r -> assertThat(r.value()).isEqualTo("this is not json"));
        }
    }

    /** Polls until the condition holds (the listener runs on its own thread), at most 20 s. */
    private static <T> T waitFor(Supplier<T> read, java.util.function.Predicate<T> done) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 20_000;
        T value = read.get();
        while (!done.test(value) && System.currentTimeMillis() < deadline) {
            Thread.sleep(200);
            value = read.get();
        }
        assertThat(done.test(value)).as("condition reached within 20 s").isTrue();
        return value;
    }
}
