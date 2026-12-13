package com.campusverse.ui;

import com.campusverse.data.CampusRepository;
import com.campusverse.data.CampusRepository.DistanceInfo;
import com.campusverse.data.CampusRepository.FacilityWithDistance;
import com.campusverse.model.CameraState;
import com.campusverse.model.CameraState.WalkAnimation;
import com.campusverse.model.Facility;
import com.campusverse.model.Facility.Category;
import com.campusverse.model.Facility.Status;

import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.DefaultListModel;
import javax.swing.JButton;
import javax.swing.JComboBox;
import javax.swing.JLabel;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JTextField;
import javax.swing.ListSelectionModel;
import javax.swing.Timer;
import javax.swing.event.DocumentEvent;
import javax.swing.event.DocumentListener;
import java.awt.BasicStroke;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Point;
import java.awt.RadialGradientPaint;
import java.awt.RenderingHints;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Path2D;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public class CampusMapPanel extends JPanel {
    private static final Color BG_SURFACE = Color.decode("#0B1517");
    private static final Color HUD_SURFACE = new Color(23, 33, 35, 232);
    private static final Color HUD_CARD_LOW = Color.decode("#131D1F");
    private static final Color HUD_CARD_HIGH = Color.decode("#222C2E");
    private static final Color PRIMARY = Color.decode("#4FDBC8");
    private static final Color ON_PRIMARY = Color.decode("#003731");
    private static final Color SECONDARY = Color.decode("#FFB95F");
    private static final Color ON_SURFACE = Color.decode("#DAE4E7");
    private static final Color ON_SURFACE_VAR = Color.decode("#BBCAC6");
    private static final Color OUTLINE = Color.decode("#3C4947");

    private final CameraState cam = new CameraState();
    private double userX = 0.2;
    private double userY = 6.2;
    private String startFacilityId = null;
    private String selectedId = "academic-blocks";
    private Category activeCategory = Category.ALL;
    private String searchQuery = "";
    private boolean showRoute = true;
    private boolean isPlacingStartPin = false;
    private boolean isDraggingStartPin = false;
    private boolean dragging = false;
    private boolean didDrag = false;
    private Point lastPointer = new Point();
    private double time = 0.0;

    private final JComboBox<StartOption> startSelector;
    private final JLabel zoomReadoutLabel;
    private final JLabel directoryCountLabel;
    private final DefaultListModel<FacilityWithDistance> directoryModel = new DefaultListModel<>();
    private final JList<FacilityWithDistance> directoryList;
    private final JLabel inspectorTitleLabel;
    private final JLabel inspectorMetaLabel;
    private final JLabel inspectorOccupancyLabel;
    private final JLabel inspectorWalkLabel;
    private final JButton setBuildingStartButton;
    private final JButton dropPinButton;
    private boolean suppressStartSelectorEvent = false;

    private static class StartOption {
        final String id;
        final String label;

        StartOption(String id, String label) {
            this.id = id;
            this.label = label;
        }

        @Override
        public String toString() {
            return label;
        }
    }

    public CampusMapPanel(Runnable onSignOut) {
        setLayout(new BorderLayout());
        setBackground(BG_SURFACE);

        // TOP-LEFT HUD: Brand, Search & Category Chips
        JPanel topHud = new JPanel();
        topHud.setLayout(new BoxLayout(topHud, BoxLayout.Y_AXIS));
        topHud.setOpaque(false);
        topHud.setBorder(BorderFactory.createEmptyBorder(16, 16, 8, 16));

        JPanel topRow = new JPanel(new FlowLayout(FlowLayout.LEFT, 8, 0));
        topRow.setOpaque(false);

        JButton brandBtn = new JButton("Campus Verse");
        brandBtn.setBackground(HUD_SURFACE);
        brandBtn.setForeground(ON_SURFACE);
        brandBtn.setFont(new Font("SansSerif", Font.BOLD, 13));
        brandBtn.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(6, 14, 6, 14)
        ));
        brandBtn.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        brandBtn.addActionListener(e -> onSignOut.run());

        JTextField searchField = new JTextField(22);
        searchField.setBackground(HUD_CARD_LOW);
        searchField.setForeground(ON_SURFACE);
        searchField.setCaretColor(PRIMARY);
        searchField.setToolTipText("Search buildings, rooms, dining...");
        searchField.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(6, 12, 6, 12)
        ));
        searchField.getDocument().addDocumentListener(new DocumentListener() {
            @Override public void insertUpdate(DocumentEvent e) { onSearch(); }
            @Override public void removeUpdate(DocumentEvent e) { onSearch(); }
            @Override public void changedUpdate(DocumentEvent e) { onSearch(); }
            private void onSearch() {
                searchQuery = searchField.getText();
                refreshDirectory();
            }
        });

        topRow.add(brandBtn);
        topRow.add(searchField);
        topHud.add(topRow);

        JPanel categoryRow = new JPanel(new FlowLayout(FlowLayout.LEFT, 6, 6));
        categoryRow.setOpaque(false);
        List<JButton> catButtons = new ArrayList<>();
        for (Category cat : Category.values()) {
            JButton btn = new JButton(cat.getLabel());
            btn.setFocusPainted(false);
            btn.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
            styleCategoryButton(btn, cat == activeCategory);
            btn.addActionListener(e -> {
                activeCategory = cat;
                for (int i = 0; i < Category.values().length; i++) {
                    styleCategoryButton(catButtons.get(i), Category.values()[i] == activeCategory);
                }
                refreshDirectory();
                repaint();
            });
            catButtons.add(btn);
            categoryRow.add(btn);
        }
        topHud.add(categoryRow);
        add(topHud, BorderLayout.NORTH);

        // RIGHT HUD: Nearby Facilities Directory & Selected Inspector
        JPanel rightHud = new JPanel();
        rightHud.setLayout(new BoxLayout(rightHud, BoxLayout.Y_AXIS));
        rightHud.setOpaque(false);
        rightHud.setPreferredSize(new Dimension(320, 0));
        rightHud.setBorder(BorderFactory.createEmptyBorder(8, 8, 16, 16));

        JPanel directoryCard = new JPanel(new BorderLayout(0, 8));
        directoryCard.setBackground(HUD_SURFACE);
        directoryCard.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(12, 12, 12, 12)
        ));

        JPanel dirHeader = new JPanel(new BorderLayout());
        dirHeader.setOpaque(false);
        JLabel dirTitle = new JLabel("Nearby Facilities");
        dirTitle.setForeground(ON_SURFACE);
        dirTitle.setFont(new Font("SansSerif", Font.BOLD, 15));
        directoryCountLabel = new JLabel("7");
        directoryCountLabel.setForeground(PRIMARY);
        directoryCountLabel.setFont(new Font("Monospaced", Font.BOLD, 12));
        dirHeader.add(dirTitle, BorderLayout.WEST);
        dirHeader.add(directoryCountLabel, BorderLayout.EAST);

        directoryList = new JList<>(directoryModel);
        directoryList.setBackground(HUD_CARD_LOW);
        directoryList.setForeground(ON_SURFACE);
        directoryList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        directoryList.setCellRenderer((list, value, index, isSelected, cellHasFocus) -> {
            JPanel row = new JPanel(new BorderLayout(4, 2));
            row.setBackground(isSelected || value.facility.getId().equals(selectedId) ? HUD_CARD_HIGH : HUD_CARD_LOW);
            row.setBorder(BorderFactory.createCompoundBorder(
                    BorderFactory.createLineBorder(
                            value.facility.getId().equals(selectedId) ? PRIMARY : OUTLINE, 1, true
                    ),
                    BorderFactory.createEmptyBorder(8, 10, 8, 10)
            ));
            JLabel name = new JLabel(value.facility.getName());
            name.setForeground(ON_SURFACE);
            name.setFont(new Font("SansSerif", Font.BOLD, 13));
            JLabel dist = new JLabel(value.distance.meters + "m");
            dist.setForeground(PRIMARY);
            dist.setFont(new Font("Monospaced", Font.PLAIN, 12));

            JLabel meta = new JLabel(value.distance.mins + " min walk · " + value.facility.getSector());
            meta.setForeground(ON_SURFACE_VAR);
            meta.setFont(new Font("SansSerif", Font.PLAIN, 11));
            JLabel status = new JLabel(value.facility.getStatus().name());
            status.setForeground(value.facility.getStatus() == Status.BUSY ? SECONDARY : PRIMARY);
            status.setFont(new Font("Monospaced", Font.PLAIN, 11));

            JPanel top = new JPanel(new BorderLayout());
            top.setOpaque(false);
            top.add(name, BorderLayout.WEST);
            top.add(dist, BorderLayout.EAST);
            JPanel bottom = new JPanel(new BorderLayout());
            bottom.setOpaque(false);
            bottom.add(meta, BorderLayout.WEST);
            bottom.add(status, BorderLayout.EAST);
            row.add(top, BorderLayout.NORTH);
            row.add(bottom, BorderLayout.SOUTH);
            return row;
        });
        directoryList.addListSelectionListener(e -> {
            if (!e.getValueIsAdjusting() && directoryList.getSelectedValue() != null) {
                selectFacility(directoryList.getSelectedValue().facility.getId(), true);
            }
        });

        JScrollPane dirScroll = new JScrollPane(directoryList);
        dirScroll.setBorder(BorderFactory.createEmptyBorder());
        dirScroll.getViewport().setBackground(HUD_CARD_LOW);

        directoryCard.add(dirHeader, BorderLayout.NORTH);
        directoryCard.add(dirScroll, BorderLayout.CENTER);

        // Inspector Card
        JPanel inspectorCard = new JPanel();
        inspectorCard.setLayout(new BoxLayout(inspectorCard, BoxLayout.Y_AXIS));
        inspectorCard.setBackground(HUD_SURFACE);
        inspectorCard.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(PRIMARY, 1, true),
                BorderFactory.createEmptyBorder(14, 14, 14, 14)
        ));

        inspectorMetaLabel = new JLabel("LIVE · CENTRAL SPINE");
        inspectorMetaLabel.setForeground(PRIMARY);
        inspectorMetaLabel.setFont(new Font("Monospaced", Font.PLAIN, 11));

        inspectorTitleLabel = new JLabel("Academic Blocks");
        inspectorTitleLabel.setForeground(ON_SURFACE);
        inspectorTitleLabel.setFont(new Font("SansSerif", Font.BOLD, 17));

        inspectorOccupancyLabel = new JLabel("Occupancy: 72% · 580/800");
        inspectorOccupancyLabel.setForeground(ON_SURFACE_VAR);
        inspectorOccupancyLabel.setFont(new Font("Monospaced", Font.PLAIN, 12));

        inspectorWalkLabel = new JLabel("From Start: 2 min · 140m");
        inspectorWalkLabel.setForeground(PRIMARY);
        inspectorWalkLabel.setFont(new Font("Monospaced", Font.PLAIN, 12));

        JPanel actionRow = new JPanel(new FlowLayout(FlowLayout.LEFT, 6, 0));
        actionRow.setOpaque(false);

        JButton interiorBtn = new JButton("Interior");
        interiorBtn.setBackground(PRIMARY);
        interiorBtn.setForeground(ON_PRIMARY);
        interiorBtn.addActionListener(e -> {
            Facility f = CampusRepository.findById(selectedId);
            cam.walkAnim = null;
            cam.targetX = f.getCenterX();
            cam.targetY = f.getCenterY();
            cam.targetZoom = f.hasInterior() ? 3.85 : 2.0;
        });

        JButton walkBtn = new JButton("Walk");
        walkBtn.setBackground(HUD_CARD_HIGH);
        walkBtn.setForeground(ON_SURFACE);
        walkBtn.addActionListener(e -> {
            Facility f = CampusRepository.findById(selectedId);
            showRoute = true;
            cam.walkAnim = new WalkAnimation(userX, userY, f.getCenterX(), f.getCenterY());
        });

        setBuildingStartButton = new JButton("Start");
        setBuildingStartButton.setBackground(HUD_CARD_HIGH);
        setBuildingStartButton.setForeground(PRIMARY);
        setBuildingStartButton.addActionListener(e -> chooseStartFacility(selectedId));

        actionRow.add(interiorBtn);
        actionRow.add(walkBtn);
        actionRow.add(setBuildingStartButton);

        inspectorCard.add(inspectorMetaLabel);
        inspectorCard.add(Box.createVerticalStrut(4));
        inspectorCard.add(inspectorTitleLabel);
        inspectorCard.add(Box.createVerticalStrut(8));
        inspectorCard.add(inspectorOccupancyLabel);
        inspectorCard.add(Box.createVerticalStrut(4));
        inspectorCard.add(inspectorWalkLabel);
        inspectorCard.add(Box.createVerticalStrut(10));
        inspectorCard.add(actionRow);

        rightHud.add(directoryCard);
        rightHud.add(Box.createVerticalStrut(10));
        rightHud.add(inspectorCard);
        add(rightHud, BorderLayout.EAST);

        // BOTTOM HUD: Starting Point Selector + Zoom Switcher
        JPanel bottomHud = new JPanel(new BorderLayout());
        bottomHud.setOpaque(false);
        bottomHud.setBorder(BorderFactory.createEmptyBorder(8, 16, 16, 16));

        JPanel startHud = new JPanel(new FlowLayout(FlowLayout.LEFT, 8, 4));
        startHud.setBackground(HUD_SURFACE);
        startHud.setBorder(BorderFactory.createLineBorder(OUTLINE, 1, true));

        startSelector = new JComboBox<>();
        startSelector.addItem(new StartOption("__quad__", "Start: Central Quad (Default)"));
        for (Facility f : CampusRepository.getFacilities()) {
            startSelector.addItem(new StartOption(f.getId(), "Start: " + f.getName()));
        }
        startSelector.setBackground(HUD_CARD_HIGH);
        startSelector.setForeground(ON_SURFACE);
        startSelector.addActionListener(e -> {
            if (suppressStartSelectorEvent) return;
            StartOption opt = (StartOption) startSelector.getSelectedItem();
            if (opt == null) return;
            if ("__quad__".equals(opt.id)) {
                updateStartPin(0.2, 6.2, null);
            } else {
                chooseStartFacility(opt.id);
            }
        });

        dropPinButton = new JButton("Drop Pin");
        dropPinButton.setBackground(HUD_CARD_HIGH);
        dropPinButton.setForeground(PRIMARY);
        dropPinButton.addActionListener(e -> {
            isPlacingStartPin = !isPlacingStartPin;
            setCursor(Cursor.getPredefinedCursor(isPlacingStartPin ? Cursor.CROSSHAIR_CURSOR : Cursor.DEFAULT_CURSOR));
            dropPinButton.setText(isPlacingStartPin ? "Click Map..." : "Drop Pin");
        });

        zoomReadoutLabel = new JLabel("0.58x");
        zoomReadoutLabel.setForeground(ON_SURFACE_VAR);
        zoomReadoutLabel.setFont(new Font("Monospaced", Font.PLAIN, 12));

        startHud.add(startSelector);
        startHud.add(dropPinButton);
        startHud.add(zoomReadoutLabel);

        JPanel zoomHud = new JPanel(new FlowLayout(FlowLayout.CENTER, 6, 4));
        zoomHud.setBackground(HUD_SURFACE);
        zoomHud.setBorder(BorderFactory.createLineBorder(OUTLINE, 1, true));

        JButton macroBtn = createZoomButton("Macro", 0.58);
        JButton walkZoomBtn = createZoomButton("Walk-Through", 1.85);
        JButton classZoomBtn = createZoomButton("Classroom", 3.85);
        JButton zoomOutBtn = new JButton("-");
        zoomOutBtn.addActionListener(e -> {
            cam.walkAnim = null;
            cam.targetZoom = Math.max(0.4, cam.targetZoom * 0.8);
        });
        JButton zoomInBtn = new JButton("+");
        zoomInBtn.addActionListener(e -> {
            cam.walkAnim = null;
            cam.targetZoom = Math.min(4.8, cam.targetZoom * 1.25);
        });
        JButton resetBtn = new JButton("Reset");
        resetBtn.addActionListener(e -> cam.reset());

        zoomHud.add(macroBtn);
        zoomHud.add(walkZoomBtn);
        zoomHud.add(classZoomBtn);
        zoomHud.add(zoomOutBtn);
        zoomHud.add(zoomInBtn);
        zoomHud.add(resetBtn);

        bottomHud.add(startHud, BorderLayout.WEST);
        bottomHud.add(zoomHud, BorderLayout.CENTER);
        add(bottomHud, BorderLayout.SOUTH);

        installCanvasInteractions();
        refreshDirectory();
        updateInspector();

        Timer renderTimer = new Timer(16, e -> {
            time += 0.016;
            cam.step();
            zoomReadoutLabel.setText(String.format("%.2fx", cam.zoom));
            repaint();
        });
        renderTimer.start();
    }

    private JButton createZoomButton(String label, double presetZoom) {
        JButton btn = new JButton(label);
        btn.setBackground(HUD_CARD_HIGH);
        btn.setForeground(ON_SURFACE);
        btn.addActionListener(e -> {
            cam.walkAnim = null;
            cam.targetZoom = presetZoom;
        });
        return btn;
    }

    private void styleCategoryButton(JButton btn, boolean active) {
        btn.setBackground(active ? PRIMARY : HUD_SURFACE);
        btn.setForeground(active ? ON_PRIMARY : ON_SURFACE_VAR);
        btn.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(active ? PRIMARY : OUTLINE, 1, true),
                BorderFactory.createEmptyBorder(4, 12, 4, 12)
        ));
    }

    private void chooseStartFacility(String facilityId) {
        Facility f = CampusRepository.findById(facilityId);
        double sx = f.getCenterX();
        double sy = f.getY() + f.getD() + 0.4;
        updateStartPin(sx, sy, f.getId());

        // Automatically switch destination to nearest remaining place if user was inspecting the chosen start
        if (selectedId.equals(f.getId())) {
            CampusRepository.getFacilities().stream()
                    .filter(item -> !item.getId().equals(f.getId()))
                    .min(Comparator.comparingInt(item -> CampusRepository.getDistanceInfo(item, sx, sy).meters))
                    .ifPresent(nearest -> selectedId = nearest.getId());
        }
        refreshDirectory();
        updateInspector();
    }

    private void updateStartPin(double wx, double wy, String facilityId) {
        userX = wx;
        userY = wy;
        startFacilityId = facilityId;
        isPlacingStartPin = false;
        dropPinButton.setText("Drop Pin");
        setCursor(Cursor.getDefaultCursor());

        suppressStartSelectorEvent = true;
        String targetId = facilityId == null ? "__quad__" : facilityId;
        for (int i = 0; i < startSelector.getItemCount(); i++) {
            if (startSelector.getItemAt(i).id.equals(targetId)) {
                startSelector.setSelectedIndex(i);
                break;
            }
        }
        suppressStartSelectorEvent = false;
        refreshDirectory();
        updateInspector();
    }

    private void selectFacility(String id, boolean panTo) {
        Facility f = CampusRepository.findById(id);
        cam.walkAnim = null;
        selectedId = f.getId();
        if (panTo) {
            cam.targetX = f.getCenterX();
            cam.targetY = f.getCenterY();
            if (cam.targetZoom < 1.2) {
                cam.targetZoom = 1.65;
            }
        }
        updateInspector();
        repaint();
    }

    private void refreshDirectory() {
        List<FacilityWithDistance> destinations = CampusRepository.getFilteredDestinations(
                activeCategory, searchQuery, startFacilityId, userX, userY
        );
        directoryModel.clear();
        for (FacilityWithDistance item : destinations) {
            directoryModel.addElement(item);
        }
        directoryCountLabel.setText(String.valueOf(destinations.size()));
    }

    private void updateInspector() {
        Facility f = CampusRepository.findById(selectedId);
        DistanceInfo dist = CampusRepository.getDistanceInfo(f, userX, userY);
        String title = cam.targetZoom >= 2.6 && f.hasInterior() && f.getRoomName() != null
                ? f.getRoomName()
                : f.getName();
        inspectorTitleLabel.setText(title);
        inspectorMetaLabel.setText(f.getStatus().name() + " · " + f.getSector());
        inspectorOccupancyLabel.setText("Occupancy: " + f.getOccupancy());
        inspectorWalkLabel.setText("From Start: " + dist.mins + " min · " + dist.meters + "m");
        setBuildingStartButton.setText(f.getId().equals(startFacilityId) ? "Starting Here" : "Start");
    }

    private void installCanvasInteractions() {
        MouseAdapter adapter = new MouseAdapter() {
            @Override
            public void mousePressed(MouseEvent e) {
                double[] uScreen = project(userX, userY, 0.14);
                if (Math.hypot(e.getX() - uScreen[0], e.getY() - uScreen[1]) < 18) {
                    isDraggingStartPin = true;
                    return;
                }
                dragging = true;
                didDrag = false;
                cam.walkAnim = null;
                lastPointer = e.getPoint();
            }

            @Override
            public void mouseDragged(MouseEvent e) {
                if (isDraggingStartPin) {
                    double[] pt = screenToWorld(e.getX(), e.getY());
                    updateStartPin(pt[0], pt[1], null);
                    return;
                }
                if (!dragging) return;
                if (e.getPoint().distance(lastPointer) > 3) {
                    didDrag = true;
                }
                double dx = (e.getX() - lastPointer.x) / (44.0 * cam.zoom);
                double dy = (e.getY() - lastPointer.y) / (44.0 * cam.zoom);
                cam.targetX -= (dx * 0.577 + dy);
                cam.targetY -= (dy - dx * 0.577);
                lastPointer = e.getPoint();
            }

            @Override
            public void mouseReleased(MouseEvent e) {
                if (isDraggingStartPin) {
                    isDraggingStartPin = false;
                    return;
                }
                if (!didDrag) {
                    double[] pt = screenToWorld(e.getX(), e.getY());
                    if (isPlacingStartPin) {
                        updateStartPin(pt[0], pt[1], null);
                    } else {
                        for (Facility b : CampusRepository.getFacilities()) {
                            if (pt[0] >= b.getX() && pt[0] <= b.getX() + b.getW()
                                    && pt[1] >= b.getY() && pt[1] <= b.getY() + b.getD()) {
                                selectFacility(b.getId(), false);
                                break;
                            }
                        }
                    }
                }
                dragging = false;
            }

            @Override
            public void mouseClicked(MouseEvent e) {
                if (e.getClickCount() == 2) {
                    double[] pt = screenToWorld(e.getX(), e.getY());
                    updateStartPin(pt[0], pt[1], null);
                }
            }
        };

        addMouseListener(adapter);
        addMouseMotionListener(adapter);
        addMouseWheelListener(e -> {
            cam.walkAnim = null;
            double[] before = screenToWorld(e.getX(), e.getY());
            double factor = e.getWheelRotation() < 0 ? 1.14 : 0.88;
            cam.targetZoom = Math.max(0.4, Math.min(4.8, cam.targetZoom * factor));
            cam.targetX += (before[0] - cam.targetX) * 0.14;
            cam.targetY += (before[1] - cam.targetY) * 0.14;
        });
    }

    private double[] project(double wx, double wy, double wz) {
        double dx = wx - cam.x;
        double dy = wy - cam.y;
        double unit = 44.0 * cam.zoom;
        double sx = getWidth() * 0.44 + (dx - dy) * unit * 0.866;
        double sy = getHeight() * 0.5 + (dx + dy) * unit * 0.5 - wz * unit;
        return new double[]{sx, sy};
    }

    private double[] screenToWorld(double sx, double sy) {
        double unit = 44.0 * cam.zoom;
        double rx = (sx - getWidth() * 0.44) / (unit * 0.866);
        double ry = (sy - getHeight() * 0.5) / (unit * 0.5);
        double dx = (rx + ry) * 0.5;
        double dy = (ry - rx) * 0.5;
        return new double[]{
                Math.max(-24, Math.min(24, cam.x + dx)),
                Math.max(-20, Math.min(22, cam.y + dy))
        };
    }

    private void drawCastShadow(Graphics2D g2, double x, double y, double w, double d, double h) {
        double sx = h * 0.35;
        double sy = h * 0.28;
        double[] p0 = project(x + sx, y + sy, 0.01);
        double[] p1 = project(x + w + sx, y + sy, 0.01);
        double[] p2 = project(x + w + sx, y + d + sy, 0.01);
        double[] p3 = project(x + sx, y + d + sy, 0.01);
        Path2D shadow = new Path2D.Double();
        shadow.moveTo(p0[0], p0[1]);
        shadow.lineTo(p1[0], p1[1]);
        shadow.lineTo(p2[0], p2[1]);
        shadow.lineTo(p3[0], p3[1]);
        shadow.closePath();
        g2.setColor(new Color(4, 10, 12, 108));
        g2.fill(shadow);
    }

    private void drawIsoBox(
            Graphics2D g2, double x, double y, double z, double w, double d, double h,
            Color topCol, Color leftCol, Color rightCol, Color strokeCol, float lineW
    ) {
        double[] p100 = project(x + w, y, z);
        double[] p110 = project(x + w, y + d, z);
        double[] p010 = project(x, y + d, z);
        double[] p001 = project(x, y, z + h);
        double[] p101 = project(x + w, y, z + h);
        double[] p111 = project(x + w, y + d, z + h);
        double[] p011 = project(x, y + d, z + h);

        Path2D left = new Path2D.Double();
        left.moveTo(p010[0], p010[1]);
        left.lineTo(p110[0], p110[1]);
        left.lineTo(p111[0], p111[1]);
        left.lineTo(p011[0], p011[1]);
        left.closePath();
        g2.setColor(leftCol);
        g2.fill(left);

        Path2D right = new Path2D.Double();
        right.moveTo(p100[0], p100[1]);
        right.lineTo(p110[0], p110[1]);
        right.lineTo(p111[0], p111[1]);
        right.lineTo(p101[0], p101[1]);
        right.closePath();
        g2.setColor(rightCol);
        g2.fill(right);

        Path2D top = new Path2D.Double();
        top.moveTo(p001[0], p001[1]);
        top.lineTo(p101[0], p101[1]);
        top.lineTo(p111[0], p111[1]);
        top.lineTo(p011[0], p011[1]);
        top.closePath();
        g2.setColor(topCol);
        g2.fill(top);

        if (strokeCol != null) {
            g2.setColor(strokeCol);
            g2.setStroke(new BasicStroke(lineW));
            g2.draw(top);
            g2.drawLine((int) p110[0], (int) p110[1], (int) p111[0], (int) p111[1]);
        }
    }

    private void drawGroundPatch(Graphics2D g2, double x, double y, double w, double d, Color fillCol, Color strokeCol) {
        double[] p0 = project(x, y, 0.01);
        double[] p1 = project(x + w, y, 0.01);
        double[] p2 = project(x + w, y + d, 0.01);
        double[] p3 = project(x, y + d, 0.01);
        Path2D patch = new Path2D.Double();
        patch.moveTo(p0[0], p0[1]);
        patch.lineTo(p1[0], p1[1]);
        patch.lineTo(p2[0], p2[1]);
        patch.lineTo(p3[0], p3[1]);
        patch.closePath();
        g2.setColor(fillCol);
        g2.fill(patch);
        if (strokeCol != null) {
            g2.setColor(strokeCol);
            g2.setStroke(new BasicStroke(1.2f));
            g2.draw(patch);
        }
    }

    private void drawParkBench(Graphics2D g2, double bx, double by, boolean horizontal, double bz) {
        double seatW = horizontal ? 0.72 : 0.28;
        double seatD = horizontal ? 0.28 : 0.72;
        drawCastShadow(g2, bx, by, seatW, seatD, 0.24);
        drawIsoBox(g2, bx, by, bz + 0.12, seatW, seatD, 0.08,
                Color.decode("#B88246"), Color.decode("#7A5228"), Color.decode("#9A6B36"),
                new Color(255, 185, 95, 115), 0.8f);
        if (horizontal) {
            drawIsoBox(g2, bx, by, bz + 0.2, seatW, 0.08, 0.16,
                    Color.decode("#C48D4F"), Color.decode("#82582C"), Color.decode("#A4733B"),
                    new Color(255, 185, 95, 115), 0.7f);
        } else {
            drawIsoBox(g2, bx, by, bz + 0.2, 0.08, seatD, 0.16,
                    Color.decode("#C48D4F"), Color.decode("#82582C"), Color.decode("#A4733B"),
                    new Color(255, 185, 95, 115), 0.7f);
        }
    }

    private void drawParkedCar(Graphics2D g2, double cx, double cy, double baseZ, Color topCol, Color sideCol, Color accentCol) {
        drawIsoBox(g2, cx, cy, baseZ, 0.42, 0.72, 0.16, topCol, sideCol, Color.decode("#214750"), accentCol, 0.6f);
        drawIsoBox(g2, cx + 0.05, cy + 0.14, baseZ + 0.16, 0.32, 0.38, 0.11,
                Color.decode("#0E2328"), Color.decode("#09181B"), Color.decode("#133036"),
                new Color(218, 228, 231, 140), 0.5f);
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

        // Infinite Scroll Grid
        int gridSpan = (int) Math.ceil(28.0 / Math.max(0.4, cam.zoom));
        int gxStart = (int) Math.floor(cam.x) - gridSpan;
        int gxEnd = (int) Math.floor(cam.x) + gridSpan;
        int gyStart = (int) Math.floor(cam.y) - gridSpan;
        int gyEnd = (int) Math.floor(cam.y) + gridSpan;

        g2.setColor(new Color(79, 219, 200, 16));
        g2.setStroke(new BasicStroke(1f));
        for (int gx = gxStart; gx <= gxEnd; gx++) {
            double[] a = project(gx, gyStart, 0);
            double[] b = project(gx, gyEnd, 0);
            g2.drawLine((int) a[0], (int) a[1], (int) b[0], (int) b[1]);
        }
        for (int gy = gyStart; gy <= gyEnd; gy++) {
            double[] a = project(gxStart, gy, 0);
            double[] b = project(gxEnd, gy, 0);
            g2.drawLine((int) a[0], (int) a[1], (int) b[0], (int) b[1]);
        }

        // Campus Boundary & Botanical Gardens
        drawGroundPatch(g2, -14.5, -8.5, 30.0, 23.0, new Color(13, 29, 32, 140), new Color(79, 219, 200, 46));
        drawGroundPatch(g2, -5.2, -0.4, 4.2, 2.6, new Color(16, 185, 129, 28), new Color(79, 219, 200, 76));
        drawGroundPatch(g2, 1.4, -0.4, 4.2, 2.6, new Color(16, 185, 129, 28), new Color(79, 219, 200, 76));
        drawGroundPatch(g2, -1.2, -0.2, 2.4, 2.0, new Color(20, 184, 166, 62), PRIMARY);

        // Axial Boulevards
        g2.setColor(new Color(79, 219, 200, 56));
        g2.setStroke(new BasicStroke((float) Math.max(2.0, 5.2 * cam.zoom)));
        for (double[][] ave : CampusRepository.AVENUES) {
            double[] pA = project(ave[0][0], ave[0][1], 0.02);
            double[] pB = project(ave[1][0], ave[1][1], 0.02);
            g2.drawLine((int) pA[0], (int) pA[1], (int) pB[0], (int) pB[1]);
        }

        // Animated Navigational Route from Start Pin to Selected Facility
        Facility sel = CampusRepository.findById(selectedId);
        if (showRoute && sel != null) {
            double[] u = project(userX, userY, 0.06);
            double[] mid = project(sel.getCenterX(), userY, 0.06);
            double[] dest = project(sel.getCenterX(), sel.getCenterY(), 0.06);
            g2.setColor(PRIMARY);
            float phase = (float) ((-time * 24.0) % 14.0);
            g2.setStroke(new BasicStroke((float) Math.max(2.5, 3.5 * cam.zoom),
                    BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND, 10f, new float[]{8f, 6f}, Math.abs(phase)));
            Path2D route = new Path2D.Double();
            route.moveTo(u[0], u[1]);
            route.lineTo(mid[0], mid[1]);
            route.lineTo(dest[0], dest[1]);
            g2.draw(route);
        }

        // Sort & Render 3D Facilities
        List<Facility> sorted = new ArrayList<>(CampusRepository.getFacilities());
        sorted.sort(Comparator.comparingDouble(b -> b.getX() + b.getY()));
        for (Facility b : sorted) {
            boolean isSelected = b.getId().equals(selectedId);
            drawCastShadow(g2, b.getX(), b.getY(), b.getW(), b.getD(), b.getH());

            if (b.isPark()) {
                drawIsoBox(g2, b.getX(), b.getY(), 0, b.getW(), b.getD(), 0.12,
                        Color.decode("#13352D"), Color.decode("#0B201B"), Color.decode("#174238"),
                        isSelected ? b.getAccent() : new Color(79, 219, 200, 108), isSelected ? 2.0f : 1.2f);
                double cx = b.getCenterX();
                double cy = b.getCenterY();
                drawIsoBox(g2, cx - 0.72, cy - 0.62, 0.17, 1.44, 1.24, 0.22,
                        Color.decode("#1B484F"), Color.decode("#112E33"), Color.decode("#163B42"), PRIMARY, 1.1f);
                drawIsoBox(g2, cx - 0.18, cy - 0.18, 0.4, 0.36, 0.36, 0.42,
                        PRIMARY, Color.decode("#16877A"), Color.decode("#22B5A3"), Color.WHITE, 0.9f);
                double gx = b.getX() + 0.65;
                double gy = b.getY() + 1.68;
                drawIsoBox(g2, gx, gy, 0.14, 1.3, 1.25, 0.12,
                        Color.decode("#2D291C"), Color.decode("#1F1C13"), Color.decode("#383222"), SECONDARY, 0.8f);
                drawIsoBox(g2, gx - 0.08, gy - 0.08, 1.02, 1.46, 1.41, 0.13,
                        Color.decode("#3A3221"), Color.decode("#262015"), Color.decode("#312A1C"), SECONDARY, 1.1f);
                drawParkBench(g2, cx - 0.36, cy - 1.48, true, 0.14);
                drawParkBench(g2, cx - 0.36, cy + 1.18, true, 0.14);
                drawParkBench(g2, cx + 1.45, cy - 0.36, false, 0.14);
                drawParkBench(g2, cx + 1.45, cy + 0.56, false, 0.14);
                continue;
            }

            if (b.isPond()) {
                drawIsoBox(g2, b.getX(), b.getY(), 0, b.getW(), b.getD(), 0.14,
                        Color.decode("#13352D"), Color.decode("#0A1E19"), Color.decode("#174238"),
                        isSelected ? b.getAccent() : new Color(79, 219, 200, 120), isSelected ? 2.0f : 1.2f);
                drawIsoBox(g2, b.getX() + 0.35, b.getY() + 0.35, 0.09, b.getW() - 0.7, b.getD() - 0.7, 0.09,
                        Color.decode("#0D464F"), Color.decode("#082D33"), Color.decode("#0B3940"), PRIMARY, 1.1f);
                drawIsoBox(g2, b.getX() + 2.75, b.getY() + 0.12, 0.22, 0.95, b.getD() - 0.24, 0.1,
                        Color.decode("#8F6235"), Color.decode("#5C3D1E"), Color.decode("#734D28"), SECONDARY, 0.9f);
                drawIsoBox(g2, b.getX() + 4.15, b.getY() + 1.25, 0.22, 2.1, 1.95, 0.12,
                        Color.decode("#7C542D"), Color.decode("#4F341B"), Color.decode("#664423"), SECONDARY, 1.0f);
                drawIsoBox(g2, b.getX() + 4.17, b.getY() + 1.27, 1.06, 2.06, 1.91, 0.09,
                        new Color(79, 219, 200, 115), new Color(20, 184, 166, 90), new Color(45, 212, 191, 102), PRIMARY, 1.1f);
                drawParkBench(g2, b.getX() + 4.83, b.getY() + 2.0, true, 0.34);
                continue;
            }

            if (b.isDroneLab()) {
                drawIsoBox(g2, b.getX(), b.getY(), 0, 3.5, b.getD(), b.getH(),
                        b.getColorTop(), b.getColorLeft(), b.getColorRight(),
                        isSelected ? b.getAccent() : new Color(79, 219, 200, 115), isSelected ? 2.0f : 1.1f);
                drawIsoBox(g2, b.getX() + 0.55, b.getY() + 0.55, b.getH(), 2.4, 2.3, 0.38,
                        Color.decode("#1D4E59"), Color.decode("#113038"), Color.decode("#163F48"), PRIMARY, 1.0f);
                drawIsoBox(g2, b.getX() + 3.7, b.getY() + 0.2, 0, b.getW() - 3.7, b.getD() - 0.4, 0.38,
                        Color.decode("#142930"), Color.decode("#0B191E"), Color.decode("#102127"), PRIMARY, 1.2f);
                double hoverZ = 1.28 + Math.sin(time * 3.2) * 0.16;
                drawIsoBox(g2, b.getX() + 4.85, b.getY() + 1.52, hoverZ, 0.36, 0.36, 0.12,
                        PRIMARY, Color.decode("#158074"), Color.decode("#22B5A3"), Color.WHITE, 0.9f);
                continue;
            }

            if (b.isAmphitheater()) {
                drawIsoBox(g2, b.getX(), b.getY(), 0, b.getW(), b.getD(), 0.22,
                        Color.decode("#1D2830"), Color.decode("#11191E"), Color.decode("#162026"),
                        isSelected ? b.getAccent() : new Color(255, 185, 95, 115), isSelected ? 2.0f : 1.1f);
                drawIsoBox(g2, b.getX() + 0.25, b.getY() + 0.18, 0.22, b.getW() - 0.5, 1.15, 0.24,
                        Color.decode("#24333D"), Color.decode("#162027"), Color.decode("#1C2932"), SECONDARY, 0.8f);
                drawIsoBox(g2, b.getX() + 0.55, b.getY() + 0.25, 0.46, b.getW() - 1.1, 0.78, 0.22,
                        Color.decode("#2B3D48"), Color.decode("#1A262E"), Color.decode("#22313B"), SECONDARY, 0.8f);
                drawIsoBox(g2, b.getX() + 1.15, b.getY() + 1.42, 0.22, b.getW() - 2.3, 0.62, 0.18,
                        Color.decode("#163D44"), Color.decode("#0E282D"), Color.decode("#123238"), PRIMARY, 1.0f);
                drawIsoBox(g2, b.getX() + 1.19, b.getY() + 1.48, 1.08, b.getW() - 2.38, 0.18, 0.1,
                        SECONDARY, Color.decode("#A66D1C"), Color.decode("#D48F2A"), Color.WHITE, 0.9f);
                continue;
            }

            drawIsoBox(g2, b.getX(), b.getY(), 0, b.getW(), b.getD(), b.getH(),
                    b.getColorTop(), b.getColorLeft(), b.getColorRight(),
                    isSelected ? b.getAccent() : new Color(79, 219, 200, 80),
                    isSelected ? 2.0f : 1.0f);

            if (b.hasClockTower()) {
                drawIsoBox(g2, b.getCenterX() - 0.6, b.getCenterY() - 0.6, b.getH(), 1.2, 1.2, 2.2,
                        Color.decode("#22525A"), Color.decode("#153439"), Color.decode("#1B444B"), PRIMARY, 1.4f);
            }

            if (b.getCategory() == Category.PARKING) {
                if ("faculty".equals(b.getParkingRole())) {
                    drawIsoBox(g2, b.getX() + 0.35, b.getY() + 0.25, b.getH(), 0.75, 0.65, 0.55,
                            Color.decode("#224C54"), Color.decode("#143036"), Color.decode("#1B3E45"), PRIMARY, 1.0f);
                    drawParkedCar(g2, b.getX() + 1.78, b.getY() + 0.58, b.getH(), Color.decode("#2B616C"), Color.decode("#183A42"), PRIMARY);
                    drawParkedCar(g2, b.getX() + 3.38, b.getY() + 0.58, b.getH(), Color.decode("#455A64"), Color.decode("#263238"), PRIMARY);
                    drawIsoBox(g2, b.getX() + 1.4, b.getY() + 2.55, b.getH() + 0.68, b.getW() - 2.0, 1.25, 0.09,
                            Color.decode("#173D47"), Color.decode("#0E282F"), Color.decode("#12333B"), PRIMARY, 1.0f);
                } else {
                    drawIsoBox(g2, b.getX() + 0.55, b.getY() + 1.5, b.getH(), 5.7, 0.3, 0.28,
                            Color.decode("#1D3C42"), Color.decode("#13282C"), Color.decode("#183338"), SECONDARY, 0.9f);
                    drawParkedCar(g2, b.getX() + 0.72, b.getY() + 0.48, b.getH(), Color.decode("#375A63"), Color.decode("#1E353B"), SECONDARY);
                    drawParkedCar(g2, b.getX() + 2.28, b.getY() + 0.48, b.getH(), Color.decode("#4B5B63"), Color.decode("#293338"), PRIMARY);
                    drawIsoBox(g2, b.getX() + 6.9, b.getY() + 0.5, b.getH() + 0.58, 3.25, 2.2, 0.08,
                            Color.decode("#29352E"), Color.decode("#19221D"), Color.decode("#212C26"), SECONDARY, 0.9f);
                    drawIsoBox(g2, b.getX() + 1.0, b.getY() + 3.55, b.getH(), 1.15, 0.46, 0.36,
                            SECONDARY, Color.decode("#B87200"), Color.decode("#E08F00"), Color.WHITE, 0.9f);
                    drawIsoBox(g2, b.getX() + 3.6, b.getY() + 3.55, b.getH(), 1.15, 0.46, 0.36,
                            SECONDARY, Color.decode("#B87200"), Color.decode("#E08F00"), Color.WHITE, 0.9f);
                }
            }
        }

        // Botanical garden benches
        drawParkBench(g2, -4.1, 2.02, true, 0.02);
        drawParkBench(g2, -2.3, 2.02, true, 0.02);
        drawParkBench(g2, 2.3, 2.02, true, 0.02);
        drawParkBench(g2, 4.1, 2.02, true, 0.02);

        // Trees
        for (double[] tree : CampusRepository.TREES) {
            double[] base = project(tree[0], tree[1], 0);
            double[] top = project(tree[0], tree[1], 0.72);
            g2.setColor(OUTLINE);
            g2.drawLine((int) base[0], (int) base[1], (int) top[0], (int) top[1]);
            double r = Math.max(3.2, 6.4 * cam.zoom);
            g2.setColor(new Color(20, 184, 166, 72));
            g2.fill(new Ellipse2D.Double(top[0] - r, top[1] - r, r * 2, r * 2));
        }

        // Lamp Posts when zoomed in
        if (cam.zoom > 1.05) {
            for (double[] lamp : CampusRepository.LAMP_POSTS) {
                double[] base = project(lamp[0], lamp[1], 0);
                double[] top = project(lamp[0], lamp[1], 0.9);
                float rad = (float) Math.max(10.0, 18.0 * cam.zoom);
                g2.setPaint(new RadialGradientPaint((float) base[0], (float) base[1], rad,
                        new float[]{0f, 1f}, new Color[]{new Color(255, 185, 95, 56), new Color(255, 185, 95, 0)}));
                g2.fill(new Ellipse2D.Double(base[0] - rad, base[1] - rad, rad * 2, rad * 2));
                g2.setColor(SECONDARY);
                g2.fill(new Ellipse2D.Double(top[0] - 2.5, top[1] - 2.5, 5, 5));
            }
        }

        // Interactive Current Location Pin (Amber Beacon)
        double[] uScreen = project(userX, userY, 0.14);
        double pulse = 10.0 + Math.sin(time * 3.5) * 3.0;
        g2.setColor(new Color(255, 185, 95, 72));
        g2.fill(new Ellipse2D.Double(uScreen[0] - pulse, uScreen[1] - pulse, pulse * 2, pulse * 2));
        g2.setColor(SECONDARY);
        g2.fill(new Ellipse2D.Double(uScreen[0] - 5.5, uScreen[1] - 5.5, 11, 11));
        g2.setColor(Color.WHITE);
        g2.setStroke(new BasicStroke(1.5f));
        g2.draw(new Ellipse2D.Double(uScreen[0] - 5.5, uScreen[1] - 5.5, 11, 11));

        g2.dispose();
    }
}
