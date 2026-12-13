# Campus Verse Security Specification

## 1. Data Invariants
1. **User Profile & Preferences Isolation (`/users/{userId}`)**: A user can only read, create, and update their own document (`request.auth.uid == userId`). `userId` and `createdAt` are immutable after creation, and `campusHandle` is never readable by other users.
2. **Bookmarks Ownership (`/users/{userId}/bookmarks/{facilityId}`)**: Bookmarks can only be read, listed, created, and deleted by the parent user (`request.auth.uid == userId`), and `ownerId` must match `userId`.
3. **Facility Live Counters (`/facilityStats/{facilityId}`)**: Only verified authenticated users may read or update live check-in counters; updates are strictly bounded to changing `activeCheckIns` by at most `±1` per operation, and `facilityId` is immutable.
4. **Campus Notices (`/campusNotes/{noteId}`)**: Authenticated verified users may create notices with `authorId == request.auth.uid` and `createdAt == request.time`. Notices are immutable on update and may only be deleted by their original author.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/users/uid1`**: `auth == null` -> denied.
2. **Cross-user PII read on `/users/uid2` by `uid1`**: `request.auth.uid != userId` -> denied.
3. **User list scraping on `/users`**: `allow list: if false` -> denied.
4. **Identity spoofing on `/users/uid1` create**: `{ userId: "uid2", ... }` -> denied.
5. **Shadow ghost field injection on `/users/uid1`**: `{ ..., isAdmin: true }` -> denied by `keys().hasOnly(...)`.
6. **Unverified email write on `/campusNotes/n1`**: `email_verified == false` -> denied.
7. **Timestamp forgery on `/campusNotes/n1`**: `{ ..., createdAt: "2020-01-01T00:00:00Z" }` -> denied (`!= request.time`).
8. **Oversized message payload (>180 chars) on `/campusNotes/n1`**: rejected by `message.size() <= 180`.
9. **Unauthorized delete of another user's note `/campusNotes/n1`**: `existing().authorId != request.auth.uid` -> denied.
10. **ID poisoning (>128 chars or invalid chars) on `/facilityStats/{id}`**: rejected by `isValidId()`.
11. **Counter inflation attack (`activeCheckIns: 9999`) on `/facilityStats/cafeteria` update**: rejected by `±1` delta guard.
12. **Bookmark hijacking on `/users/uid1/bookmarks/cafeteria` by `uid2`**: rejected by parent `isOwner(userId)`.
