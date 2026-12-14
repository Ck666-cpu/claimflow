package com.claimflow.notification;

import com.claimflow.notification.NotificationService.NotificationView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * The caller's notifications. This service has no user table: the caller is whoever the verified access
 * token names (jwt mode), or the X-User-Id header (header mode, stub).
 */
@RestController
@RequestMapping("/api/v1/notifications")
@Tag(name = "Notifications")
class NotificationController {

    static final String USER_HEADER = "X-User-Id";

    private final NotificationService notificationService;
    private final boolean jwtMode;
    private final String userIdClaim;

    NotificationController(NotificationService notificationService,
                           @Value("${claimflow.auth.mode:jwt}") String authMode,
                           @Value("${claimflow.auth.user-id-claim:sub}") String userIdClaim) {
        this.notificationService = notificationService;
        this.jwtMode = !"header".equalsIgnoreCase(authMode);
        this.userIdClaim = userIdClaim;
    }

    @GetMapping("/mine")
    @Operation(summary = "My notifications, newest first")
    public List<NotificationView> mine(@AuthenticationPrincipal Jwt jwt,
                                       @RequestHeader(name = USER_HEADER, required = false) String userId) {
        return notificationService.mine(caller(jwt, userId));
    }

    @PostMapping("/{id}/read")
    @Operation(summary = "Mark one of my notifications as read")
    public NotificationView markRead(@AuthenticationPrincipal Jwt jwt,
                                     @RequestHeader(name = USER_HEADER, required = false) String userId,
                                     @PathVariable UUID id) {
        return notificationService.markRead(caller(jwt, userId), id);
    }

    private UUID caller(Jwt jwt, String header) {
        String value;
        String source;
        if (jwtMode) {
            if (jwt == null) {
                throw new UnauthenticatedException("A valid access token is required");
            }
            value = jwt.getClaimAsString(userIdClaim);
            source = "The '" + userIdClaim + "' claim";
        } else {
            value = header;
            source = USER_HEADER;
        }
        if (value == null || value.isBlank()) {
            throw new UnauthenticatedException(jwtMode ? source + " is missing" : "Missing " + USER_HEADER + " header");
        }
        try {
            return UUID.fromString(value.trim());
        } catch (IllegalArgumentException e) {
            throw new UnauthenticatedException(source + " is not a valid UUID");
        }
    }
}
