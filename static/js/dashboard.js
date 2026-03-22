"use strict";

// ── Chart instances ───────────────────────────────────────────────────────────
let volumeChart = null;
let prChart = null;
let prDataCache = {};

// ── Helpers ───────────────────────────────────────────────────────────────────

function getThemeColors() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    return {
        isDark,
        gridColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
        textColor: isDark ? "#e0e0e0" : "#212529",
    };
}

// ── Theme toggle ──────────────────────────────────────────────────────────────

function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
    document.getElementById("themeToggle").textContent =
        theme === "dark" ? "Light Mode" : "Dark Mode";
    refreshChartsTheme();
}

function refreshChartsTheme() {
    const { gridColor, textColor } = getThemeColors();
    [volumeChart, prChart].forEach((chart) => {
        if (!chart) return;
        chart.options.scales.x.ticks.color = textColor;
        chart.options.scales.x.grid.color = gridColor;
        chart.options.scales.y.ticks.color = textColor;
        chart.options.scales.y.grid.color = gridColor;
        if (chart.options.plugins.legend) {
            chart.options.plugins.legend.labels.color = textColor;
        }
        chart.update("none");
    });
}

// ── Volume trend chart ────────────────────────────────────────────────────────

async function loadVolume() {
    try {
        const res = await fetch("/volume_data");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        renderVolumeChart(data);
    } catch (err) {
        console.error("Failed to load volume data:", err);
        showCanvasError("volumeChart", "Could not load volume data.");
    }
}

function renderVolumeChart(data) {
    const ctx = document.getElementById("volumeChart").getContext("2d");
    const { gridColor, textColor } = getThemeColors();

    if (volumeChart) volumeChart.destroy();

    if (!data.labels || data.labels.length === 0) {
        showCanvasError("volumeChart", "No workout data available yet.");
        return;
    }

    volumeChart = new Chart(ctx, {
        type: "line",
        data: {
            labels: data.labels,
            datasets: [
                {
                    label: "Volume (kg)",
                    data: data.values,
                    borderColor: "#4d9fff",
                    backgroundColor: "rgba(77,159,255,0.12)",
                    fill: true,
                    tension: 0.35,
                    pointRadius: 4,
                    pointHoverRadius: 6,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: textColor } },
                tooltip: { mode: "index", intersect: false },
            },
            scales: {
                x: {
                    ticks: { color: textColor, maxRotation: 45, font: { size: 11 } },
                    grid: { color: gridColor },
                },
                y: {
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                    title: { display: true, text: "Volume (kg)", color: textColor },
                },
            },
        },
    });
}

// ── Personal records chart ────────────────────────────────────────────────────

async function loadPR() {
    try {
        const res = await fetch("/pr_data");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        prDataCache = await res.json();
        populatePRSelect();
    } catch (err) {
        console.error("Failed to load PR data:", err);
        showCanvasError("prChart", "Could not load PR data.");
    }
}

function populatePRSelect() {
    const select = document.getElementById("exerciseSelect");
    const exercises = Object.keys(prDataCache).sort();

    if (exercises.length === 0) {
        select.innerHTML = '<option value="">No exercises found</option>';
        showCanvasError("prChart", "No exercise data available yet.");
        return;
    }

    select.innerHTML = exercises
        .map((ex) => `<option value="${ex}">${ex}</option>`)
        .join("");

    select.addEventListener("change", (e) => renderPRChart(e.target.value));
    select.value = exercises[0];
    renderPRChart(exercises[0]);
}

function renderPRChart(exercise) {
    const ctx = document.getElementById("prChart").getContext("2d");
    const exData = prDataCache[exercise] || [];
    const { gridColor, textColor } = getThemeColors();

    if (prChart) prChart.destroy();

    if (exData.length === 0) {
        showCanvasError("prChart", "No PR data for this exercise.");
        return;
    }

    prChart = new Chart(ctx, {
        type: "line",
        data: {
            labels: exData.map((e) => e.date),
            datasets: [
                {
                    label: `${exercise} — PR (kg)`,
                    data: exData.map((e) => e.weight),
                    borderColor: "#2ecc71",
                    backgroundColor: "rgba(46,204,113,0.12)",
                    fill: true,
                    tension: 0.2,
                    pointRadius: 5,
                    pointHoverRadius: 7,
                },
            ],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: textColor } },
                tooltip: { mode: "index", intersect: false },
            },
            scales: {
                x: {
                    ticks: { color: textColor, maxRotation: 45, font: { size: 11 } },
                    grid: { color: gridColor },
                },
                y: {
                    ticks: { color: textColor },
                    grid: { color: gridColor },
                    title: { display: true, text: "Weight (kg)", color: textColor },
                },
            },
        },
    });
}

// ── Recent workouts table ─────────────────────────────────────────────────────

async function loadRecent() {
    try {
        const res = await fetch("/recent_workouts");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const workouts = await res.json();
        renderRecentTable(workouts);
    } catch (err) {
        console.error("Failed to load recent workouts:", err);
        document.getElementById("workoutsBody").innerHTML =
            '<tr><td colspan="3" class="no-data">Could not load workouts.</td></tr>';
    }
}

function renderRecentTable(workouts) {
    const tbody = document.getElementById("workoutsBody");
    if (!workouts || workouts.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="3" class="no-data">No workouts recorded yet.</td></tr>';
        return;
    }
    tbody.innerHTML = workouts
        .map(
            (w) => `
        <tr>
            <td>${w.date}</td>
            <td>${w.name}</td>
            <td>${w.volume.toLocaleString()}</td>
        </tr>`
        )
        .join("");
}

// ── Error helper ──────────────────────────────────────────────────────────────

function showCanvasError(canvasId, msg) {
    const canvas = document.getElementById(canvasId);
    if (canvas) {
        canvas.style.display = "none";
        const p = document.createElement("p");
        p.className = "no-data";
        p.textContent = msg;
        canvas.parentElement.appendChild(p);
    }
}

// ── Refresh button ────────────────────────────────────────────────────────────

async function doRefresh() {
    const btn = document.getElementById("refreshBtn");
    btn.disabled = true;
    btn.textContent = "Refreshing...";
    try {
        const res = await fetch("/refresh");
        const d = await res.json();
        if (d.updated_at) {
            document.getElementById("lastUpdated").textContent =
                "Last updated: " + d.updated_at;
        }
        await loadAll();
    } catch (err) {
        console.error("Refresh failed:", err);
    } finally {
        btn.disabled = false;
        btn.textContent = "Refresh";
    }
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

async function loadAll() {
    await Promise.all([loadVolume(), loadPR(), loadRecent()]);
}

document.addEventListener("DOMContentLoaded", () => {
    // Apply saved theme
    const savedTheme = localStorage.getItem("theme") || "light";
    applyTheme(savedTheme);

    // Theme toggle
    document.getElementById("themeToggle").addEventListener("click", () => {
        const current =
            document.documentElement.getAttribute("data-theme") || "light";
        applyTheme(current === "dark" ? "light" : "dark");
    });

    // Refresh button
    document.getElementById("refreshBtn").addEventListener("click", doRefresh);

    // Load all data
    loadAll();
});
