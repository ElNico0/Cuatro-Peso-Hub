package cl.cuatropeso.enlace;

// The view-only variant has no AccessibilityService and cannot apply input.
// Live still handles the encoder's keyframe requests over the video socket.
final class Touch {
    static final boolean INCLUDED=false;
    static boolean available(){return false;}
    static void apply(Live ignored,int[] packet){}
    static void ask(Main ignored){}
}
