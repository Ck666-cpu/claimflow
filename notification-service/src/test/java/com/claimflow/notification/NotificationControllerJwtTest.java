package com.claimflow.notification;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.UUID;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Whose notifications: the token's sub, never a header the caller can type in. */
@WebMvcTest(controllers = NotificationController.class, properties = "claimflow.auth.mode=jwt")
@Import(SecurityConfig.class)
class NotificationControllerJwtTest {

    static final UUID ALICE = UUID.fromString("00000000-0000-0000-0000-000000000001");
    static final UUID RAJ = UUID.fromString("00000000-0000-0000-0000-000000000002");

    @Autowired MockMvc mvc;
    @MockitoBean NotificationService service;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void tokenSubjectDecidesWhoseNotifications() throws Exception {
        when(service.mine(ALICE)).thenReturn(List.of());

        // The header claims to be Raj; the token says Alice. The token wins.
        mvc.perform(get("/api/v1/notifications/mine").header("X-User-Id", RAJ.toString())
                        .with(jwt().jwt(j -> j.subject(ALICE.toString()))))
                .andExpect(status().isOk());
        verify(service).mine(ALICE);
    }

    @Test
    void noTokenIs401() throws Exception {
        mvc.perform(get("/api/v1/notifications/mine").header("X-User-Id", ALICE.toString()))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(service);
    }
}
