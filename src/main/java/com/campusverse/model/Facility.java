package com.campusverse.model;

import java.awt.Color;
import java.util.List;

public class Facility {
    public enum Category {
        ALL("All"),
        ACADEMIC("Academic"),
        DINING("Dining"),
        SPORTS("Sports"),
        PARKS("Parks"),
        DORM("Hostels"),
        PARKING("Parking");

        private final String label;

        Category(String label) {
            this.label = label;
        }

        public String getLabel() {
            return label;
        }
    }

    public enum Status {
        LIVE, OPEN, BUSY
    }

    private final String id;
    private final String name;
    private final Category category;
    private final String sector;
    private final Status status;
    private final String occupancy;
    private final String description;
    private final double x;
    private final double y;
    private final double w;
    private final double d;
    private final double h;
    private final boolean hasClockTower;
    private final boolean auditorium;
    private final boolean sportsComplex;
    private final boolean park;
    private final boolean pond;
    private final boolean droneLab;
    private final boolean amphitheater;
    private final String parkingRole;
    private final Color colorTop;
    private final Color colorLeft;
    private final Color colorRight;
    private final Color accent;
    private final boolean hasInterior;
    private final String roomName;
    private final List<String> rooms;

    public Facility(
            String id,
            String name,
            Category category,
            String sector,
            Status status,
            String occupancy,
            String description,
            double x,
            double y,
            double w,
            double d,
            double h,
            boolean hasClockTower,
            boolean auditorium,
            boolean sportsComplex,
            boolean park,
            boolean pond,
            boolean droneLab,
            boolean amphitheater,
            String parkingRole,
            Color colorTop,
            Color colorLeft,
            Color colorRight,
            Color accent,
            boolean hasInterior,
            String roomName,
            List<String> rooms
    ) {
        this.id = id;
        this.name = name;
        this.category = category;
        this.sector = sector;
        this.status = status;
        this.occupancy = occupancy;
        this.description = description;
        this.x = x;
        this.y = y;
        this.w = w;
        this.d = d;
        this.h = h;
        this.hasClockTower = hasClockTower;
        this.auditorium = auditorium;
        this.sportsComplex = sportsComplex;
        this.park = park;
        this.pond = pond;
        this.droneLab = droneLab;
        this.amphitheater = amphitheater;
        this.parkingRole = parkingRole;
        this.colorTop = colorTop;
        this.colorLeft = colorLeft;
        this.colorRight = colorRight;
        this.accent = accent;
        this.hasInterior = hasInterior;
        this.roomName = roomName;
        this.rooms = rooms;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public Category getCategory() { return category; }
    public String getSector() { return sector; }
    public Status getStatus() { return status; }
    public String getOccupancy() { return occupancy; }
    public String getDescription() { return description; }
    public double getX() { return x; }
    public double getY() { return y; }
    public double getW() { return w; }
    public double getD() { return d; }
    public double getH() { return h; }
    public boolean hasClockTower() { return hasClockTower; }
    public boolean isAuditorium() { return auditorium; }
    public boolean isSportsComplex() { return sportsComplex; }
    public boolean isPark() { return park; }
    public boolean isPond() { return pond; }
    public boolean isDroneLab() { return droneLab; }
    public boolean isAmphitheater() { return amphitheater; }
    public String getParkingRole() { return parkingRole; }
    public Color getColorTop() { return colorTop; }
    public Color getColorLeft() { return colorLeft; }
    public Color getColorRight() { return colorRight; }
    public Color getAccent() { return accent; }
    public boolean hasInterior() { return hasInterior; }
    public String getRoomName() { return roomName; }
    public List<String> getRooms() { return rooms; }

    public double getCenterX() { return x + w * 0.5; }
    public double getCenterY() { return y + d * 0.5; }

    @Override
    public String toString() {
        return name;
    }
}
