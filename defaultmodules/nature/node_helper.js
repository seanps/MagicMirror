const NodeHelper = require("node_helper");
const Log = require("logger");
const { fetch } = require("undici");

const CATEGORY_LABELS = {
	Aves: "Bird",
	Mammalia: "Mammal",
	Reptilia: "Reptile",
	Fungi: "Fungus"
};

module.exports = NodeHelper.create({
	start () {
		Log.log(`Starting node helper for: ${this.name}`);
		this.config = null;
		this.timer = null;
		this.lastData = null;
	},

	stop () {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "CONFIG") {
			if (!this.config) {
				this.config = payload;
				this.fetchSightings();
			} else if (this.lastData) {
				this.sendSocketNotification("NATURE_DATA", this.lastData);
			}
		}
	},

	async fetchSightings () {
		const { lat, lon, radius, taxa, researchGradeOnly, maxResults, updateInterval } = this.config;

		const params = new URLSearchParams({
			lat,
			lng: lon,
			radius,
			iconic_taxa: taxa.join(","),
			order_by: "observed_on",
			order: "desc",
			per_page: String(maxResults)
		});
		if (researchGradeOnly) params.set("quality_grade", "research");

		const url = `https://api.inaturalist.org/v1/observations?${params}`;

		try {
			const res = await fetch(url);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const json = await res.json();

			const sightings = json.results.map((obs) => ({
				id: obs.id,
				name: obs.taxon?.preferred_common_name || obs.taxon?.name || "Unknown",
				scientificName: obs.taxon?.name || "",
				category: CATEGORY_LABELS[obs.taxon?.iconic_taxon_name] || obs.taxon?.iconic_taxon_name || "",
				place: obs.place_guess || "",
				// Absolute timestamp; the browser turns it into "5m ago" so it stays honest
				// between the 3-hourly fetches. time_observed_at has a clock time attached,
				// observed_on is date-only and only used as a fallback.
				observedAt: obs.time_observed_at || obs.observed_on,
				qualityGrade: obs.quality_grade,
				observer: obs.user?.login || ""
			}));

			this.lastData = { sightings };
			this.sendSocketNotification("NATURE_DATA", this.lastData);
			Log.log(`Nature: sent ${sightings.length} sightings`);
		} catch (err) {
			Log.error("Nature: fetch error:", err.message);
			this.sendSocketNotification("NATURE_DATA", { sightings: [] });
		}

		this.timer = setTimeout(() => this.fetchSightings(), updateInterval);
	}
});
