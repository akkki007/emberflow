import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";

import "./index.css";
import { AppLayout } from "@/components/app/app-layout";
import { CalibrationPage } from "@/pages/calibration";
import { CarbonPage } from "@/pages/carbon";
import { ChatPage } from "@/pages/chat";
import { RunsPage } from "@/pages/runs";
import { OverviewPage } from "@/pages/overview";
import { WorkloadPage } from "@/pages/workload";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<OverviewPage />} />
          <Route path="chat" element={<ChatPage />} />
          <Route path="workload" element={<WorkloadPage />} />
          <Route path="calibration" element={<CalibrationPage />} />
          <Route path="runs" element={<RunsPage />} />
          <Route path="carbon" element={<CarbonPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
