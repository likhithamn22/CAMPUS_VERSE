package com.campusverse.ui;

import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JTextField;
import javax.swing.SwingConstants;
import javax.swing.Timer;
import java.awt.BasicStroke;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.GradientPaint;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GridBagLayout;
import java.awt.RenderingHints;
import java.awt.geom.Path2D;
import java.util.function.Consumer;

public class SignInPanel extends JPanel {
    private static final Color BG_SURFACE = Color.decode("#0B1517");
    private static final Color BG_CARD = new Color(23, 33, 35, 235);
    private static final Color BG_INPUT = Color.decode("#131D1F");
    private static final Color PRIMARY = Color.decode("#4FDBC8");
    private static final Color ON_PRIMARY = Color.decode("#003731");
    private static final Color SECONDARY = Color.decode("#FFB95F");
    private static final Color ON_SURFACE = Color.decode("#DAE4E7");
    private static final Color ON_SURFACE_VAR = Color.decode("#BBCAC6");
    private static final Color OUTLINE = Color.decode("#3C4947");

    private final JTextField campusIdField;
    private final JLabel statusHintLabel;
    private double time = 0.0;
    private double zoomBoost = 1.0;
    private boolean transitioning = false;

    public SignInPanel(String initialCampusId, Consumer<String> onEnterCampus) {
        setLayout(new BorderLayout());
        setBackground(BG_SURFACE);

        // Top Telemetry Bar
        JPanel topBar = new JPanel(new BorderLayout());
        topBar.setOpaque(false);
        topBar.setBorder(BorderFactory.createEmptyBorder(20, 24, 0, 24));

        JLabel brandPill = createPillLabel("Nova Polytechnic", PRIMARY);
        JLabel beaconPill = createPillLabel("142 LIVE BEACONS · N4 QUAD", ON_SURFACE_VAR);

        topBar.add(brandPill, BorderLayout.WEST);
        topBar.add(beaconPill, BorderLayout.EAST);
        add(topBar, BorderLayout.NORTH);

        // Center Login Card
        JPanel centerWrapper = new JPanel(new GridBagLayout());
        centerWrapper.setOpaque(false);

        JPanel card = new JPanel();
        card.setLayout(new BoxLayout(card, BoxLayout.Y_AXIS));
        card.setBackground(BG_CARD);
        card.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(32, 32, 28, 32)
        ));
        card.setPreferredSize(new Dimension(420, 360));

        JLabel title = new JLabel("Campus Verse", SwingConstants.CENTER);
        title.setAlignmentX(CENTER_ALIGNMENT);
        title.setForeground(ON_SURFACE);
        title.setFont(new Font("SansSerif", Font.BOLD, 28));

        JLabel subtitle = new JLabel(
                "<html><div style='text-align:center;width:280px;'>Enter your campus ID to launch the live 3D isometric map of Nova Polytechnic.</div></html>",
                SwingConstants.CENTER
        );
        subtitle.setAlignmentX(CENTER_ALIGNMENT);
        subtitle.setForeground(ON_SURFACE_VAR);
        subtitle.setFont(new Font("SansSerif", Font.PLAIN, 13));

        JLabel inputLabel = new JLabel("Campus ID or Email");
        inputLabel.setAlignmentX(LEFT_ALIGNMENT);
        inputLabel.setForeground(ON_SURFACE_VAR);
        inputLabel.setFont(new Font("SansSerif", Font.BOLD, 12));

        campusIdField = new JTextField(initialCampusId);
        campusIdField.setMaximumSize(new Dimension(Integer.MAX_VALUE, 40));
        campusIdField.setBackground(BG_INPUT);
        campusIdField.setForeground(ON_SURFACE);
        campusIdField.setCaretColor(PRIMARY);
        campusIdField.setFont(new Font("SansSerif", Font.PLAIN, 14));
        campusIdField.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(8, 12, 8, 12)
        ));

        statusHintLabel = new JLabel("Single-step verification · No password required");
        statusHintLabel.setAlignmentX(LEFT_ALIGNMENT);
        statusHintLabel.setForeground(ON_SURFACE_VAR);
        statusHintLabel.setFont(new Font("SansSerif", Font.PLAIN, 11));

        JButton enterBtn = new JButton("Enter Campus");
        enterBtn.setAlignmentX(CENTER_ALIGNMENT);
        enterBtn.setMaximumSize(new Dimension(Integer.MAX_VALUE, 42));
        enterBtn.setBackground(PRIMARY);
        enterBtn.setForeground(ON_PRIMARY);
        enterBtn.setFocusPainted(false);
        enterBtn.setFont(new Font("SansSerif", Font.BOLD, 14));
        enterBtn.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        enterBtn.addActionListener(e -> {
            String trimmed = campusIdField.getText().trim();
            if (trimmed.isEmpty()) {
                statusHintLabel.setForeground(Color.decode("#FFB4AB"));
                statusHintLabel.setText("Please enter your Campus ID or email, or use Guest Preview.");
                return;
            }
            launchTransition(trimmed, onEnterCampus);
        });

        JPanel footer = new JPanel(new BorderLayout());
        footer.setOpaque(false);
        footer.setMaximumSize(new Dimension(Integer.MAX_VALUE, 32));
        footer.setBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, OUTLINE));

        JLabel coords = new JLabel("42.3601° N · 71.0942° W");
        coords.setForeground(ON_SURFACE_VAR);
        coords.setFont(new Font("Monospaced", Font.PLAIN, 11));
        coords.setBorder(BorderFactory.createEmptyBorder(10, 0, 0, 0));

        JButton guestBtn = new JButton("Guest Preview");
        guestBtn.setContentAreaFilled(false);
        guestBtn.setBorderPainted(false);
        guestBtn.setForeground(PRIMARY);
        guestBtn.setFont(new Font("SansSerif", Font.BOLD, 12));
        guestBtn.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        guestBtn.setBorder(BorderFactory.createEmptyBorder(10, 0, 0, 0));
        guestBtn.addActionListener(e -> launchTransition("guest@novapoly.edu", onEnterCampus));

        footer.add(coords, BorderLayout.WEST);
        footer.add(guestBtn, BorderLayout.EAST);

        card.add(title);
        card.add(Box.createVerticalStrut(8));
        card.add(subtitle);
        card.add(Box.createVerticalStrut(20));
        card.add(inputLabel);
        card.add(Box.createVerticalStrut(6));
        card.add(campusIdField);
        card.add(Box.createVerticalStrut(6));
        card.add(statusHintLabel);
        card.add(Box.createVerticalStrut(18));
        card.add(enterBtn);
        card.add(Box.createVerticalStrut(18));
        card.add(footer);

        centerWrapper.add(card);
        add(centerWrapper, BorderLayout.CENTER);

        Timer animTimer = new Timer(16, e -> {
            time += 0.008;
            if (transitioning) {
                zoomBoost = Math.min(1.8, zoomBoost + 0.035);
            }
            repaint();
        });
        animTimer.start();
    }

    private void launchTransition(String campusId, Consumer<String> onEnterCampus) {
        if (transitioning) return;
        transitioning = true;
        Timer transitionTimer = new Timer(420, e -> {
            ((Timer) e.getSource()).stop();
            transitioning = false;
            zoomBoost = 1.0;
            onEnterCampus.accept(campusId);
        });
        transitionTimer.setRepeats(false);
        transitionTimer.start();
    }

    private JLabel createPillLabel(String text, Color textColor) {
        JLabel label = new JLabel(text);
        label.setOpaque(true);
        label.setBackground(new Color(23, 33, 35, 210));
        label.setForeground(textColor);
        label.setFont(new Font("SansSerif", Font.BOLD, 12));
        label.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(6, 14, 6, 14)
        ));
        return label;
    }

    private double[] iso(double gx, double gy, double gz) {
        double scale = 34.0 * zoomBoost;
        double sx = getWidth() * 0.5 + (gx - gy) * scale * 0.866;
        double sy = getHeight() * 0.54 + (gx + gy) * scale * 0.5 - gz * scale;
        return new double[]{sx, sy};
    }

    private void drawWireBox(Graphics2D g2, double x, double y, double w, double d, double h, Color stroke, Color fillTop) {
        double[] p100 = iso(x + w, y, 0);
        double[] p110 = iso(x + w, y + d, 0);
        double[] p010 = iso(x, y + d, 0);
        double[] p001 = iso(x, y, h);
        double[] p101 = iso(x + w, y, h);
        double[] p111 = iso(x + w, y + d, h);
        double[] p011 = iso(x, y + d, h);

        Path2D top = new Path2D.Double();
        top.moveTo(p001[0], p001[1]);
        top.lineTo(p101[0], p101[1]);
        top.lineTo(p111[0], p111[1]);
        top.lineTo(p011[0], p011[1]);
        top.closePath();

        g2.setColor(fillTop);
        g2.fill(top);
        g2.setColor(stroke);
        g2.setStroke(new BasicStroke(1f));
        g2.draw(top);

        g2.drawLine((int) p100[0], (int) p100[1], (int) p101[0], (int) p101[1]);
        g2.drawLine((int) p110[0], (int) p110[1], (int) p111[0], (int) p111[1]);
        g2.drawLine((int) p010[0], (int) p010[1], (int) p011[0], (int) p011[1]);
        g2.drawLine((int) p100[0], (int) p100[1], (int) p110[0], (int) p110[1]);
        g2.drawLine((int) p110[0], (int) p110[1], (int) p010[0], (int) p010[1]);
    }

    @Override
    protected void paintComponent(Graphics g) {
        super.paintComponent(g);
        Graphics2D g2 = (Graphics2D) g.create();
        g2.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);

        int w = getWidth();
        int h = getHeight();
        g2.setColor(BG_SURFACE);
        g2.fillRect(0, 0, w, h);

        // Ambient Isometric Grid
        g2.setColor(new Color(79, 219, 200, 20));
        for (int i = -14; i <= 14; i++) {
            double[] a = iso(i, -14, 0);
            double[] b = iso(i, 14, 0);
            g2.drawLine((int) a[0], (int) a[1], (int) b[0], (int) b[1]);
            double[] c = iso(-14, i, 0);
            double[] d = iso(14, i, 0);
            g2.drawLine((int) c[0], (int) c[1], (int) d[0], (int) d[1]);
        }

        double drift = Math.sin(time) * 0.15;
        drawWireBox(g2, -6, -5, 3.5, 2.5, 2.2 + drift, new Color(79, 219, 200, 56), new Color(20, 184, 166, 18));
        drawWireBox(g2, 2, -6, 2.8, 3.2, 2.8 - drift, new Color(79, 219, 200, 46), new Color(20, 184, 166, 14));
        drawWireBox(g2, -5, 3, 2.4, 2.4, 1.5, new Color(SECONDARY.getRed(), SECONDARY.getGreen(), SECONDARY.getBlue(), 56), new Color(245, 158, 11, 16));
        drawWireBox(g2, 3.5, 2.5, 3.0, 2.2, 1.9, new Color(79, 219, 200, 50), new Color(20, 184, 166, 16));

        // Subtle radial vignette
        GradientPaint vignette = new GradientPaint(
                0, 0, new Color(11, 21, 23, 100),
                0, h, new Color(11, 21, 23, 225)
        );
        g2.setPaint(vignette);
        g2.fillRect(0, 0, w, h);
        g2.dispose();
    }
}
