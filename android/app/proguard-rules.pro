# R8 rules of the app (M9-10). What Capacitor finds by reflection (plugins, their methods and annotations) is kept by the
# consumer rules of @capacitor/android; the ads and billing libraries bring their own.

# cdv-purchase logs raw purchase tokens with Log.d (ADR 021): no debug or verbose log is left in a release.
# android-debug.yml looks for one of its messages in the built code.
-assumenosideeffects class android.util.Log {
    public static int d(...);
    public static int v(...);
}

# Readable crash reports in Play Console: the bundle carries the mapping, the lines stay.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
