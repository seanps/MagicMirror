Module.register("nature", {
	defaults: {
		lat: 44.65,
		lon: -63.57,
		radius: 25,
		taxa: ["Aves", "Mammalia", "Reptilia", "Fungi"],
		researchGradeOnly: false,
		maxResults: 6,
		updateInterval: 3 * 60 * 60 * 1000,
		relativeTimeInterval: 60 * 1000
	},

	start () {
		this.sightings = null;
		this.rendered = null; // serialised copy of what is currently on screen
		this.sendSocketNotification("CONFIG", this.config);

		/*
		 * Sightings are only refetched every few hours, so the "5m ago" labels have to be
		 * recomputed locally or they freeze at whatever they said when the data arrived.
		 */
		this.startTicking();
	},

	suspend () {
		clearInterval(this.timer);
		this.timer = null;
	},

	resume () {
		this.startTicking();
		this.refresh();
	},

	startTicking () {
		if (this.timer) return;
		this.timer = setInterval(() => this.refresh(), this.config.relativeTimeInterval);
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "NATURE_DATA") {
			this.sightings = payload.sightings;
			this.refresh();
		}
	},

	// Repaint only when the rendered text would actually differ.
	refresh () {
		const next = JSON.stringify(this.getTemplateData());
		if (next === this.rendered) return;
		this.rendered = next;
		this.updateDom(300);
	},

	relativeTime (dateStr) {
		if (!dateStr) return "";
		const mins = Math.round((Date.now() - new Date(dateStr).getTime()) / 60000);
		if (mins < 1) return "just now";
		if (mins < 60) return `${mins}m ago`;
		const hours = Math.round(mins / 60);
		if (hours < 24) return `${hours}h ago`;
		return `${Math.round(hours / 24)}d ago`;
	},

	getTemplate () {
		return "templates/nature.njk";
	},

	getTemplateData () {
		return {
			sightings: this.sightings?.map((s) => ({
				...s,
				observedOn: this.relativeTime(s.observedAt)
			})) ?? null
		};
	}
});
