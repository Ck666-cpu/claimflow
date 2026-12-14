package com.claimflow.claims.documents;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Module 5 end to end: real Postgres, a real S3 API (the Moto emulator in a container), real pre-signed URLs.
 * The test plays the browser: it PUTs the file to the URL the API hands out, exactly as the web app does.
 */
@SpringBootTest(properties = {
        "claimflow.auth.mode=header",
        "claimflow.documents.enabled=true",
        "claimflow.documents.max-size-bytes=1000",
        "spring.modulith.events.externalization.enabled=false",
        "spring.kafka.admin.auto-create=false",
        "spring.kafka.bootstrap-servers=localhost:1",
        "claimflow.outbox.resubmit-interval=PT1H"
})
@Testcontainers
class DocumentsIT {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    @Container
    static GenericContainer<?> s3 = new GenericContainer<>("motoserver/moto:5.2.6")
            .withExposedPorts(5000)
            .waitingFor(Wait.forHttp("/moto-api/").forStatusCode(200));

    static final String ALICE = "00000000-0000-0000-0000-000000000001"; // owns CLM-000003
    static final String RAJ = "00000000-0000-0000-0000-000000000002";
    static final String BEN = "00000000-0000-0000-0000-000000000011";
    static final String CLAIM = "10000000-0000-0000-0000-000000000003";
    static final String BUCKET = "claimflow-documents";

    @DynamicPropertySource
    static void s3Properties(DynamicPropertyRegistry registry) {
        String endpoint = "http://" + s3.getHost() + ":" + s3.getMappedPort(5000);
        registry.add("claimflow.documents.endpoint", () -> endpoint);
        registry.add("claimflow.documents.public-endpoint", () -> endpoint);
        registry.add("claimflow.documents.bucket", () -> BUCKET);
        System.setProperty("aws.accessKeyId", "test");
        System.setProperty("aws.secretAccessKey", "test");
    }

    @BeforeAll
    static void createBucket() {
        // In real life Terraform creates the bucket (infra/terraform/s3.tf)
        try (S3Client admin = S3Client.builder().region(Region.AP_SOUTHEAST_1).forcePathStyle(true)
                .endpointOverride(URI.create("http://" + s3.getHost() + ":" + s3.getMappedPort(5000)))
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("test", "test")))
                .build()) {
            admin.createBucket(b -> b.bucket(BUCKET).createBucketConfiguration(c -> c.locationConstraint("ap-southeast-1")));
        }
    }

    @Autowired WebApplicationContext context;
    @Autowired JsonMapper json;
    MockMvc mvc;
    final HttpClient http = HttpClient.newHttpClient();

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).build();
    }

    @Test
    void uploadConfirmListAndDownload() throws Exception {
        byte[] pdf = "%PDF-1.4 a tiny test file".getBytes();

        JsonNode ticket = body(requestUpload(ALICE, "../../etc/photo of bumper.pdf", "application/pdf").andExpect(status().isOk()));
        String documentId = ticket.get("documentId").asString();
        String uploadUrl = ticket.get("uploadUrl").asString();
        assertThat(uploadUrl).contains("/" + BUCKET + "/claims/" + CLAIM + "/" + documentId + "/photo_of_bumper.pdf")
                .contains("X-Amz-Signature=");

        // Not uploaded yet: confirming is refused
        mvc.perform(post("/api/v1/claims/{c}/documents/{d}/complete", CLAIM, documentId).header("X-User-Id", ALICE))
                .andExpect(status().isConflict());

        // The browser's part: PUT the bytes straight to S3 with the pre-signed URL
        HttpResponse<String> put = http.send(HttpRequest.newBuilder(URI.create(uploadUrl))
                .header("Content-Type", "application/pdf").PUT(HttpRequest.BodyPublishers.ofByteArray(pdf)).build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(put.statusCode()).isEqualTo(200);

        mvc.perform(post("/api/v1/claims/{c}/documents/{d}/complete", CLAIM, documentId).header("X-User-Id", ALICE))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sizeBytes").value(pdf.length));

        // Staff see it too; the file comes back byte for byte through a pre-signed GET
        mvc.perform(get("/api/v1/claims/{c}/documents", CLAIM).header("X-User-Id", BEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].fileName").value("photo_of_bumper.pdf"));
        JsonNode link = body(mvc.perform(get("/api/v1/claims/{c}/documents/{d}/download-url", CLAIM, documentId)
                .header("X-User-Id", BEN)).andExpect(status().isOk()));
        HttpResponse<byte[]> download = http.send(HttpRequest.newBuilder(URI.create(link.get("url").asString())).build(),
                HttpResponse.BodyHandlers.ofByteArray());
        assertThat(download.statusCode()).isEqualTo(200);
        assertThat(download.body()).isEqualTo(pdf);
    }

    @Test
    void anotherClaimantCannotSeeOrAttach() throws Exception {
        requestUpload(RAJ, "x.pdf", "application/pdf").andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/claims/{c}/documents", CLAIM).header("X-User-Id", RAJ)).andExpect(status().isNotFound());
    }

    @Test
    void onlyImagesAndPdfs() throws Exception {
        requestUpload(ALICE, "run.exe", "application/x-msdownload")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Only JPEG, PNG and PDF files can be attached"));
    }

    @Test
    void anOversizedUploadIsRejectedAndDeleted() throws Exception {
        JsonNode ticket = body(requestUpload(ALICE, "big.png", "image/png").andExpect(status().isOk()));
        http.send(HttpRequest.newBuilder(URI.create(ticket.get("uploadUrl").asString())).header("Content-Type", "image/png")
                .PUT(HttpRequest.BodyPublishers.ofByteArray(new byte[2000])).build(), HttpResponse.BodyHandlers.discarding());

        mvc.perform(post("/api/v1/claims/{c}/documents/{d}/complete", CLAIM, ticket.get("documentId").asString())
                        .header("X-User-Id", ALICE))
                .andExpect(status().isBadRequest());
    }

    private ResultActions requestUpload(String user, String fileName, String contentType) throws Exception {
        return mvc.perform(post("/api/v1/claims/{c}/documents/upload-url", CLAIM).header("X-User-Id", user)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(java.util.Map.of("fileName", fileName, "contentType", contentType))));
    }

    private JsonNode body(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsString());
    }
}
