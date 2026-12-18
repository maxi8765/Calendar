// The installed app opens straight into the calendar, even from an older install that started here.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) location.replace('/app/');
