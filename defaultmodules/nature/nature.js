Module.register("nature", {
	defaults: {
		lat: 44.65,
		lon: -63.57,
		radius: 25,
		taxa: ["Aves", "Mammalia", "Reptilia", "Fungi"],
		researchGradeOnly: false,
		maxResults: 6,
		updateInterval: 3 * 60 * 60 * 1000,
		qrCycleInterval: 10 * 1000
	},

	start () {
		this.sightings = null;
		this.sendSocketNotification("CONFIG", this.config);
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "NATURE_DATA") {
			this.sightings = payload.sightings;
			this.updateDom(300);
		}
	},

	getTemplate () {
		return "templates/nature.njk";
	},

	getTemplateData () {
		const sightings = this.sightings?.map((s) => ({
			...s,
			qrUrl: `https://api.qrserver.com/v1/create-qr-code/?size=80x80&data=${encodeURIComponent(`https://inaturalist.org/observations/${s.id}`)}`
		})) || this.sightings;
		return { sightings };
	}
});
