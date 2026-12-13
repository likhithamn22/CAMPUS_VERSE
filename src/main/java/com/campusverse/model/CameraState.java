package com.campusverse.model;

public class CameraState {
    public double x = -0.5;
    public double y = 1.4;
    public double zoom = 0.58;
    public double targetX = -0.5;
    public double targetY = 1.4;
    public double targetZoom = 0.58;

    public WalkAnimation walkAnim = null;

    public static class WalkAnimation {
        public final double sx;
        public final double sy;
        public final double ex;
        public final double ey;
        public double t = 0.0;

        public WalkAnimation(double sx, double sy, double ex, double ey) {
            this.sx = sx;
            this.sy = sy;
            this.ex = ex;
            this.ey = ey;
        }
    }

    public void step() {
        if (walkAnim != null) {
            walkAnim.t += 0.008;
            if (walkAnim.t >= 1.0) {
                walkAnim = null;
            } else {
                double p = walkAnim.t;
                targetX = walkAnim.sx + (walkAnim.ex - walkAnim.sx) * p;
                targetY = walkAnim.sy + (walkAnim.ey - walkAnim.sy) * p;
                targetZoom = 1.95;
            }
        }
        x += (targetX - x) * 0.12;
        y += (targetY - y) * 0.12;
        zoom += (targetZoom - zoom) * 0.12;
    }

    public void reset() {
        walkAnim = null;
        targetX = -0.5;
        targetY = 1.2;
        targetZoom = 0.58;
    }
}
