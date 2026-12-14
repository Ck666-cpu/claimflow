package com.claimflow.claims.documents;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import java.net.URI;

/**
 * AWS SDK v2 clients. Credentials come from the default chain: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
 * (written by Terraform for local use), a profile, or, on AWS itself, the role of the machine or pod.
 */
@Configuration
@EnableConfigurationProperties(DocumentsProperties.class)
@ConditionalOnProperty(name = "claimflow.documents.enabled", havingValue = "true")
class S3Config {

    @Bean(destroyMethod = "close")
    S3Client s3Client(DocumentsProperties props) {
        var builder = S3Client.builder()
                .region(Region.of(props.region()))
                .credentialsProvider(DefaultCredentialsProvider.builder().build());
        if (hasText(props.endpoint())) {
            builder.endpointOverride(URI.create(props.endpoint())).forcePathStyle(true);
        }
        return builder.build();
    }

    @Bean(destroyMethod = "close")
    S3Presigner s3Presigner(DocumentsProperties props) {
        var builder = S3Presigner.builder()
                .region(Region.of(props.region()))
                .credentialsProvider(DefaultCredentialsProvider.builder().build());
        String endpoint = hasText(props.publicEndpoint()) ? props.publicEndpoint() : props.endpoint();
        if (hasText(endpoint)) {
            builder.endpointOverride(URI.create(endpoint))
                    .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build());
        }
        return builder.build();
    }

    private static boolean hasText(String s) {
        return s != null && !s.isBlank();
    }
}
