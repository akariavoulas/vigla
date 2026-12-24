// Windows Script Host (JScript), invoked by the per-user Startup shortcut.
// Window style zero hides the child console. No command interpreter is used.
var node = WScript.Arguments.Item(0);
var entry = WScript.Arguments.Item(1);
var shell = new ActiveXObject("WScript.Shell");
shell.Run('"' + node + '" "' + entry + '"', 0, false);
