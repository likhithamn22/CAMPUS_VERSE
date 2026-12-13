package com.campusverse;

import com.campusverse.ui.CampusMapPanel;
import com.campusverse.ui.SignInPanel;

import javax.swing.JFrame;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;
import javax.swing.WindowConstants;
import java.awt.CardLayout;
import java.awt.Dimension;

public class Main {
    public static void main(String[] args) {
        SwingUtilities.invokeLater(() -> {
            JFrame frame = new JFrame("Campus Verse — Nova Polytechnic 3D Map");
            frame.setDefaultCloseOperation(WindowConstants.EXIT_ON_CLOSE);
            frame.setMinimumSize(new Dimension(1120, 720));
            frame.setSize(1440, 900);
            frame.setLocationRelativeTo(null);

            CardLayout layout = new CardLayout();
            JPanel root = new JPanel(layout);

            SignInPanel signInPanel = new SignInPanel("alex.chen@novapoly.edu", campusId -> {
                layout.show(root, "map");
            });

            CampusMapPanel mapPanel = new CampusMapPanel(() -> {
                layout.show(root, "signin");
            });

            root.add(signInPanel, "signin");
            root.add(mapPanel, "map");
            layout.show(root, "signin");

            frame.setContentPane(root);
            frame.setVisible(true);
        });
    }
}
