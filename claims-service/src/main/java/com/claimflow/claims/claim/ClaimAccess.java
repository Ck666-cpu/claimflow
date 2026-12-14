package com.claimflow.claims.claim;

import com.claimflow.claims.shared.CurrentUser;
import com.claimflow.claims.shared.NotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/**
 * Part of the claim module's public API for other modules (documents): may this user see this claim?
 * Same rule as reading a claim: staff any claim, a claimant only their own, everyone else 404.
 */
@Service
@Transactional(readOnly = true)
public class ClaimAccess {

    private final ClaimRepository claims;

    ClaimAccess(ClaimRepository claims) {
        this.claims = claims;
    }

    public void requireVisible(CurrentUser user, UUID claimId) {
        Claim claim = claims.findById(claimId).orElseThrow(() -> new NotFoundException("Claim " + claimId + " not found"));
        if (!user.isStaff() && !claim.isOwnedBy(user.id())) {
            throw new NotFoundException("Claim " + claimId + " not found");
        }
    }
}
