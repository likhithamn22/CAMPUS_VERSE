package com.campusverse.data;

import com.campusverse.model.Facility;
import com.campusverse.model.Facility.Category;
import com.campusverse.model.Facility.Status;

import java.awt.Color;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

public final class CampusRepository {
    private CampusRepository() {}

    public static final class DistanceInfo {
        public final int meters;
        public final int mins;

        public DistanceInfo(int meters, int mins) {
            this.meters = meters;
            this.mins = mins;
        }
    }

    public static final class FacilityWithDistance {
        public final Facility facility;
        public final DistanceInfo distance;

        public FacilityWithDistance(Facility facility, DistanceInfo distance) {
            this.facility = facility;
            this.distance = distance;
        }
    }

    private static final List<Facility> FACILITIES = Collections.unmodifiableList(Arrays.asList(
            new Facility(
                    "academic-blocks",
                    "Academic Blocks",
                    Category.ACADEMIC,
                    "CENTRAL SPINE",
                    Status.LIVE,
                    "72% · 580/800",
                    "Multi-wing engineering & lecture complex with Clock Tower, elevated skybridge, and modular classrooms.",
                    -3.2, -5.4, 6.4, 3.8, 3.0,
                    true, false, false, false, false, false, false, null,
                    Color.decode("#193C42"), Color.decode("#10282C"), Color.decode("#1E4850"), Color.decode("#4FDBC8"),
                    true,
                    "Academic Blocks · Studio 210",
                    Arrays.asList("STUDIO 210", "AERO LAB 212", "SENATE 101", "QUANTUM 104")
            ),
            new Facility(
                    "auditorium",
                    "Auditorium",
                    Category.ACADEMIC,
                    "NORTH-EAST N2",
                    Status.LIVE,
                    "44% · 350/800",
                    "Modern faceted acoustic convocation hall with cantilevered glass foyer and tiered seating.",
                    6.2, -5.2, 5.0, 4.2, 2.6,
                    false, true, false, false, false, false, false, null,
                    Color.decode("#1B4047"), Color.decode("#112A2F"), Color.decode("#214D55"), Color.decode("#4FDBC8"),
                    true,
                    "Auditorium · Main Stage",
                    Arrays.asList("MAIN STAGE", "BALCONY A", "FOYER WEST", "GREEN ROOM")
            ),
            new Facility(
                    "sports-complex",
                    "Sports Complex",
                    Category.SPORTS,
                    "WEST ARENA W1",
                    Status.OPEN,
                    "61% · 245/400",
                    "Indoor multi-sport arena, synthetic 400m athletic track oval, floodlight pylons, and aquatic deck.",
                    -12.6, -4.2, 6.4, 6.8, 1.5,
                    false, false, true, false, false, false, false, null,
                    Color.decode("#173A3F"), Color.decode("#0F272B"), Color.decode("#1D464C"), Color.decode("#4FDBC8"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "cafeteria",
                    "Cafeteria",
                    Category.DINING,
                    "CENTRAL PLAZA C1",
                    Status.BUSY,
                    "84% · 336/400",
                    "Modern glass-and-timber dining pavilion with rooftop solar pergola and terrace overlooking the gardens.",
                    -4.8, 2.8, 4.4, 3.2, 1.7,
                    false, false, false, false, false, false, false, null,
                    Color.decode("#2D291C"), Color.decode("#1F1C13"), Color.decode("#383222"), Color.decode("#FFB95F"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "college-canteen",
                    "College Canteen",
                    Category.DINING,
                    "EAST QUAD E2",
                    Status.LIVE,
                    "68% · 136/200",
                    "24/7 student night canteen, espresso kiosk, and shaded courtyard seating between labs and hostels.",
                    2.4, 2.6, 3.8, 2.8, 1.35,
                    false, false, false, false, false, false, false, null,
                    Color.decode("#2E261B"), Color.decode("#201A12"), Color.decode("#3A3022"), Color.decode("#FFB95F"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "campus-hostels",
                    "Campus Hostels",
                    Category.DORM,
                    "HOSTEL QUAD H1",
                    Status.OPEN,
                    "92% · 920/1000",
                    "Twin-wing residential towers with landscaped inner courtyard, study lounges, and rooftop gardens.",
                    8.2, 2.4, 5.4, 5.2, 3.4,
                    false, false, false, false, false, false, false, null,
                    Color.decode("#1A2F38"), Color.decode("#122128"), Color.decode("#203944"), Color.decode("#FFB95F"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "parking",
                    "Vanguard Motor Court",
                    Category.PARKING,
                    "SOUTH GATE S1 · STUDENTS",
                    Status.OPEN,
                    "142/220 Bays · 3 Shuttles",
                    "Expanded student vehicle deck with dedicated two-wheeler bays, fast EV chargers, and campus shuttle terminal.",
                    -5.0, 9.0, 10.8, 4.6, 0.42,
                    false, false, false, false, false, false, false, "student",
                    Color.decode("#172326"), Color.decode("#0F181A"), Color.decode("#1E2D31"), Color.decode("#FFB95F"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "faculty-parking",
                    "Senators Crest Court",
                    Category.PARKING,
                    "EAST GATE E3 · LECTURERS",
                    Status.OPEN,
                    "38/90 Reserved Bays",
                    "Solar-canopy reserved motor court for university lecturers, professors, and visiting fellows with direct access to East Avenue.",
                    7.0, 9.0, 7.6, 4.4, 0.44,
                    false, false, false, false, false, false, false, "faculty",
                    Color.decode("#1A272D"), Color.decode("#111A1E"), Color.decode("#22333A"), Color.decode("#4FDBC8"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "campus-park",
                    "Campus Park",
                    Category.PARKS,
                    "WEST LAWN W2",
                    Status.OPEN,
                    "34% · 85/250",
                    "Shaded college park with stone walkways, wooden benches, central reflecting fountain, and open-air pergola.",
                    -12.2, 3.2, 5.8, 4.6, 0.25,
                    false, false, false, true, false, false, false, null,
                    Color.decode("#14382F"), Color.decode("#0D251F"), Color.decode("#1A473C"), Color.decode("#10B981"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "aurora-pond",
                    "Aurora Reflection Pond",
                    Category.PARKS,
                    "WEST SANCTUARY SW1",
                    Status.OPEN,
                    "28% · 42/150",
                    "Campus bio-pond with curved timber boardwalk bridge, floating glass reading pier, koi habitat, and glowing lotus lanterns.",
                    -13.4, 9.0, 7.0, 4.5, 0.25,
                    false, false, false, false, true, false, false, null,
                    Color.decode("#0F3840"), Color.decode("#092329"), Color.decode("#144B55"), Color.decode("#4FDBC8"),
                    false,
                    null,
                    Collections.emptyList()
            ),
            new Facility(
                    "aerodrone-lab",
                    "AeroDrone & Fab Lab",
                    Category.ACADEMIC,
                    "NORTH-WEST LABS NW1",
                    Status.LIVE,
                    "54% · 65/120",
                    "Student robotics makerspace with translucent geodesic dome, 3D fabrication studio, and live outdoor autonomous drone flight pad.",
                    -12.6, -8.1, 6.4, 3.4, 1.6,
                    false, false, false, false, false, true, false, null,
                    Color.decode("#183C47"), Color.decode("#0F272E"), Color.decode("#204E5C"), Color.decode("#4FDBC8"),
                    true,
                    "AeroDrone Lab · Flight Bay A",
                    Arrays.asList("DRONE BAY A", "3D FAB LAB", "AI STUDIO", "ROVER PIT")
            ),
            new Facility(
                    "starlight-amphitheater",
                    "Starlight Amphitheater",
                    Category.PARKS,
                    "SOUTH QUAD S2",
                    Status.OPEN,
                    "38% · 115/300",
                    "Tiered open-air college amphitheater with stepped stone seating, acoustic halo stage, and illuminated event pylons.",
                    0.9, 5.8, 4.6, 2.2, 0.9,
                    false, false, false, false, false, false, true, null,
                    Color.decode("#232F38"), Color.decode("#161F26"), Color.decode("#2D3C47"), Color.decode("#FFB95F"),
                    false,
                    null,
                    Collections.emptyList()
            )
    ));

    public static final double[][][] AVENUES = {
            {{-14.5, -0.8}, {15.0, -0.8}},
            {{-14.5, 2.4}, {15.0, 2.4}},
            {{-14.5, 8.4}, {15.0, 8.4}},
            {{0.2, -8.5}, {0.2, 14.0}},
            {{-5.6, -8.5}, {-5.6, 14.0}},
            {{6.4, -8.5}, {6.4, 14.0}}
    };

    public static final double[][] TREES = {
            {-4.5, 0.3}, {-3.2, 1.4}, {-2.0, 0.4}, {2.2, 0.4},
            {3.5, 1.4}, {4.8, 0.3}, {-6.0, -5.0}, {4.2, -5.0},
            {-6.2, 4.0}, {7.2, 4.0}, {-5.2, 7.6}, {5.8, 7.6},
            {-11.7, 3.7}, {-7.1, 3.7}, {-11.7, 7.2}, {-7.1, 7.2},
            {-11.4, 5.5}, {-7.1, 5.5}, {-13.8, 9.3}, {-6.2, 13.2}
    };

    public static final double[][] LAMP_POSTS = {
            {-3.0, 2.3}, {0.2, 2.3}, {3.4, 2.3}, {-3.0, -0.9}, {3.4, -0.9},
            {-9.3, 3.3}, {-6.7, 5.5}, {-9.3, 7.6}, {-0.2, 8.5}, {9.8, 8.5}, {-9.8, 8.6}
    };

    public static List<Facility> getFacilities() {
        return FACILITIES;
    }

    public static Facility findById(String id) {
        for (Facility f : FACILITIES) {
            if (f.getId().equals(id)) {
                return f;
            }
        }
        return FACILITIES.get(0);
    }

    public static DistanceInfo getDistanceInfo(Facility f, double userX, double userY) {
        double distUnits = Math.hypot(f.getCenterX() - userX, f.getCenterY() - userY);
        int meters = Math.max(25, (int) Math.round(distUnits * 38.0));
        int mins = Math.max(1, (int) Math.round(meters / 75.0));
        return new DistanceInfo(meters, mins);
    }

    public static String getNearestZoneLabel(double wx, double wy) {
        Facility best = null;
        double minD = Double.POSITIVE_INFINITY;
        for (Facility f : FACILITIES) {
            double d = Math.hypot(f.getCenterX() - wx, f.getCenterY() - wy);
            if (d < minD) {
                minD = d;
                best = f;
            }
        }
        if (best != null && minD < 4.5) {
            return "Near " + best.getName();
        }
        return String.format("(%.1f, %.1f)", wx, wy);
    }

    /**
     * Returns facilities matching the category and query, excluding the chosen starting facility
     * so the user sees the rest of the places sorted by walking distance from their start point.
     */
    public static List<FacilityWithDistance> getFilteredDestinations(
            Category category,
            String searchQuery,
            String startFacilityId,
            double userX,
            double userY
    ) {
        String q = searchQuery == null ? "" : searchQuery.trim().toLowerCase();
        List<FacilityWithDistance> result = new ArrayList<>();

        for (Facility f : FACILITIES) {
            if (startFacilityId != null && startFacilityId.equals(f.getId())) {
                continue;
            }
            if (category != Category.ALL && f.getCategory() != category) {
                continue;
            }
            boolean matchesQuery = q.isEmpty()
                    || f.getName().toLowerCase().contains(q)
                    || f.getSector().toLowerCase().contains(q)
                    || f.getDescription().toLowerCase().contains(q)
                    || f.getRooms().stream().anyMatch(r -> r.toLowerCase().contains(q));
            if (matchesQuery) {
                result.add(new FacilityWithDistance(f, getDistanceInfo(f, userX, userY)));
            }
        }

        result.sort(Comparator.comparingInt(item -> item.distance.meters));
        return result;
    }
}
