import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import "./index.css";
import { AppLayout } from "@/components/app/app-layout";
import { ChatPage } from "@/pages/chat";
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
        <Route element={<AppLayout />}>
          <Route path="overview" element={<OverviewPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="runs" element={<RunsPage />} />
          <Route path="joint" element={<JointPage />} />
          <Route path="sweep" element={<SweepPage />} />
          <Route path="queue" element={<QueuePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
