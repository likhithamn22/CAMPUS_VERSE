package com.campusverse.data;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;

/**
 * Java 17 Firestore REST client mirroring Campus Verse's Cloud Firestore collections:
 * - /users/{userId} (saved starting point & active check-in)
 * - /users/{userId}/bookmarks/{facilityId}
 * - /facilityStats/{facilityId} (live crowd check-in counter)
 * - /campusNotes/{noteId} (live building notices)
 */
public class FirestoreSyncService {
    private final String baseUrl;
    private final HttpClient httpClient;

    public FirestoreSyncService(String projectId, String databaseId) {
        this.baseUrl = String.format(
                "https://firestore.googleapis.com/v1/projects/%s/databases/%s/documents",
                projectId,
                databaseId
        );
        this.httpClient = HttpClient.newHttpClient();
    }

    public CompletableFuture<String> fetchFacilityStats(String idToken) {
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/facilityStats?pageSize=20"))
                .header("Authorization", "Bearer " + idToken)
                .GET()
                .build();
        return httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(HttpResponse::body);
    }

    public CompletableFuture<String> saveStartingPoint(
            String userId,
            String idToken,
            String startFacilityId,
            double startX,
            double startY
    ) {
        String payload = String.format(
                "{\"fields\":{\"startFacilityId\":{\"stringValue\":\"%s\"},\"startX\":{\"doubleValue\":%.3f},\"startY\":{\"doubleValue\":%.3f}}}",
                startFacilityId == null ? "custom" : startFacilityId,
                startX,
                startY
        );
        String url = baseUrl + "/users/" + userId
                + "?updateMask.fieldPaths=startFacilityId&updateMask.fieldPaths=startX&updateMask.fieldPaths=startY";
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .header("Authorization", "Bearer " + idToken)
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                .build();
        return httpClient.sendAsync(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8))
                .thenApply(HttpResponse::body);
    }
}
