const NodeHelper = require("node_helper");
const Log = require("logger");
const { fetch } = require("undici");

const CATEGORY_LABELS = {
	Aves: "Bird",
	Mammalia: "Mammal",
	Reptilia: "Reptile",
	Fungi: "Fungus"
};

/**
 *
 * @param dateStr
 */
function relativeTime (dateStr) {
	const diff = Date.now() - new Date(dateStr).getTime();
	const mins = Math.round(diff / 60000);
	if (mins < 60) return `${mins}m ago`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.round(hours / 24);
	return `${days}d ago`;
}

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
				observedOn: relativeTime(obs.observed_on),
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
