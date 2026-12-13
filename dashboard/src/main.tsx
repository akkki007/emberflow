import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import "./index.css";
import { AppLayout } from "@/components/app/app-layout";
import { LiveLayout } from "@/components/live/live-shell";
import { LiveProvider } from "@/lib/live-context";
import { ChatPage } from "@/pages/chat";
import { FleetPage } from "@/pages/live-fleet";
import { LocationPage } from "@/pages/live-location";
import { MapPage } from "@/pages/live-map";
import { ModelPage } from "@/pages/live-model";
import { RoutesPage } from "@/pages/live-routes";
import { JointPage } from "@/pages/joint";
import { LandingPage } from "@/pages/landing";
import { QueuePage } from "@/pages/queue";
import { SweepPage } from "@/pages/sweep";
import { RunsPage } from "@/pages/runs";
import { OverviewPage } from "@/pages/overview";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route index element={<LandingPage />} />
        <Route element={<LiveProvider><AppLayout /></LiveProvider>}>
          <Route element={<LiveLayout />}>
            <Route path="chat" element={<ChatPage />} />
            <Route path="map" element={<MapPage />} />
            <Route path="routes" element={<RoutesPage />} />
            <Route path="fleet" element={<FleetPage />} />
            <Route path="model" element={<ModelPage />} />
            <Route path="location" element={<LocationPage />} />
          </Route>
          <Route path="overview" element={<OverviewPage />} />
          <Route path="runs" element={<RunsPage />} />
          <Route path="joint" element={<JointPage />} />
          <Route path="sweep" element={<SweepPage />} />
          <Route path="queue" element={<QueuePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
