package com.claimflow.claims.shared;

import org.springframework.core.MethodParameter;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

import java.util.UUID;

/**
 * Resolves a {@link CurrentUser} controller parameter.
 * <ul>
 *   <li>jwt mode: from the access token Spring Security has already verified. The user-id claim
 *       ({@code sub} for Keycloak) must name a user in the app's users table; their role there is what
 *       the services check.</li>
 *   <li>header mode: from the {@code X-User-Id} header (stub, ADR-9).</li>
 * </ul>
 */
class CurrentUserArgumentResolver implements HandlerMethodArgumentResolver {

    static final String HEADER = "X-User-Id";

    private final AppUserRepository users;
    private final boolean jwtMode;
    private final String userIdClaim;

    CurrentUserArgumentResolver(AppUserRepository users, boolean jwtMode, String userIdClaim) {
        this.users = users;
        this.jwtMode = jwtMode;
        this.userIdClaim = userIdClaim;
    }

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return CurrentUser.class.equals(parameter.getParameterType());
    }

    @Override
    public CurrentUser resolveArgument(MethodParameter parameter, ModelAndViewContainer mavContainer,
                                       NativeWebRequest request, WebDataBinderFactory binderFactory) {
        UUID id = jwtMode ? fromToken() : fromHeader(request.getHeader(HEADER));
        AppUser user = users.findById(id)
                .orElseThrow(() -> new UnauthenticatedException("Unknown user " + id));
        return new CurrentUser(user.getId(), user.getName(), user.getRole());
    }

    private UUID fromToken() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof Jwt jwt)) {
            throw new UnauthenticatedException("A valid access token is required");
        }
        String value = jwt.getClaimAsString(userIdClaim);
        if (value == null || value.isBlank()) {
            throw new UnauthenticatedException("The access token has no '" + userIdClaim + "' claim");
        }
        try {
            return UUID.fromString(value.trim());
        } catch (IllegalArgumentException e) {
            throw new UnauthenticatedException("The '" + userIdClaim + "' claim is not a user id: " + value);
        }
    }

    private static UUID fromHeader(String header) {
        if (header == null || header.isBlank()) {
            throw new UnauthenticatedException("Missing " + HEADER + " header");
        }
        try {
            return UUID.fromString(header.trim());
        } catch (IllegalArgumentException e) {
            throw new UnauthenticatedException(HEADER + " is not a valid UUID");
        }
    }
}
