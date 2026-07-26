Module.register("transit", {
	defaults: {
		stopId: "",
		routes: [],
		maxArrivals: 5,
		updateInterval: 30 * 1000
	},

	start () {
		this.arrivals = null; // null = not yet received; [] = received but empty
		this.rendered = null; // serialised copy of what is currently on screen
		this.sendSocketNotification("CONFIG", this.config);
	},

	socketNotificationReceived (notification, payload) {
		if (notification === "TRANSIT_DATA") {
			this.arrivals = payload.arrivals;

			/*
			 * Hardware acceleration is off by default, so a fade in/out costs real CPU.
			 * The feed is polled far more often than the display actually changes.
			 */
			const next = JSON.stringify(this.arrivals);
			if (next === this.rendered) return;
			this.rendered = next;

			this.updateDom(300);
		}
	},

	getTemplate () {
		return "templates/transit.njk";
	},

	getTemplateData () {
		return { arrivals: this.arrivals };
	}
});
