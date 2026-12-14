package com.claimflow.claims.shared;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springdoc.core.utils.SpringDocUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.time.Clock;
import java.util.List;

@Configuration
class WebConfig implements WebMvcConfigurer {

    private static final String USER_SCHEME = "userId";

    static {
        // CurrentUser comes from a header, not the request body or query: keep it out of the OpenAPI spec
        SpringDocUtils.getConfig().addRequestWrapperToIgnore(CurrentUser.class);
    }

    private final AppUserRepository users;
    private final boolean jwtMode;
    private final String userIdClaim;

    WebConfig(AppUserRepository users,
              @Value("${claimflow.auth.mode:jwt}") String authMode,
              @Value("${claimflow.auth.user-id-claim:sub}") String userIdClaim) {
        this.users = users;
        this.jwtMode = !"header".equalsIgnoreCase(authMode);
        this.userIdClaim = userIdClaim;
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(new CurrentUserArgumentResolver(users, jwtMode, userIdClaim));
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    /** Adds an Authorize button to Swagger UI: a bearer token in jwt mode, X-User-Id in header mode. */
    @Bean
    OpenAPI claimFlowOpenApi() {
        SecurityScheme scheme = jwtMode
                ? new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")
                : new SecurityScheme().type(SecurityScheme.Type.APIKEY).in(SecurityScheme.In.HEADER)
                        .name(CurrentUserArgumentResolver.HEADER);
        return new OpenAPI()
                .info(new Info().title("ClaimFlow claims API").version("v1")
                        .description(jwtMode
                                ? "Send an access token from the identity provider: Authorization: Bearer <token>."
                                : "Stub authentication: send a seeded user id in the X-User-Id header."))
                .components(new Components().addSecuritySchemes(USER_SCHEME, scheme))
                .addSecurityItem(new SecurityRequirement().addList(USER_SCHEME));
    }
}
