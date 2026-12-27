/*
 * Copyright (c) 2019, 2023, Oracle and/or its affiliates. All rights reserved.
 * Licensed under the MIT License.
 */
package ai.onnxruntime;

import java.io.IOException;
import java.util.EnumSet;
import java.util.logging.Logger;

/**
 * Loads the native library. Shortened from ONNX Runtime 1.22.0 for the hymn app: the libraries are in the
 * APK (or on java.library.path in tests), so nothing is unpacked, and training and extra providers are gone.
 */
final class OnnxRuntime {
  private static final Logger logger = Logger.getLogger(OnnxRuntime.class.getName());
  private static final int ORT_API_VERSION_14 = 14;
  private static boolean loaded = false;
  static long ortApiHandle;
  static long ortTrainingApiHandle;
  static boolean trainingEnabled;
  static EnumSet<OrtProvider> providers;
  private static String version;

  private OnnxRuntime() {}

  static synchronized void init() throws IOException {
    if (loaded) {
      return;
    }
    System.loadLibrary("onnxruntime");
    System.loadLibrary("onnxruntime4j_jni");
    ortApiHandle = initialiseAPIBase(ORT_API_VERSION_14);
    if (ortApiHandle == 0L) {
      throw new IllegalStateException("The ORT class files and the ORT native library do not match");
    }
    providers = initialiseProviders(ortApiHandle);
    version = initialiseVersion();
    loaded = true;
  }

  static String version() {
    return version;
  }

  static boolean extractCUDA() {
    return false;
  }

  static boolean extractROCM() {
    return false;
  }

  static boolean extractDNNL() {
    return false;
  }

  static boolean extractOpenVINO() {
    return false;
  }

  static boolean extractTensorRT() {
    return false;
  }

  static boolean extractQNN() {
    return false;
  }

  static boolean extractProviderLibrary(String libraryName) {
    return false;
  }

  /**
   * Extracts the providers array from the C API, converts it into an EnumSet.
   *
   * <p>Throws IllegalArgumentException if a provider isn't recognized (note this exception should
   * only happen during development of ONNX Runtime, if it happens at any other point, file an issue
   * on <a href="https://github.com/microsoft/onnxruntime">GitHub</a>).
   *
   * @param ortApiHandle The API Handle.
   * @return The enum set.
   */
  private static EnumSet<OrtProvider> initialiseProviders(long ortApiHandle) {
    String[] providersArray = getAvailableProviders(ortApiHandle);

    EnumSet<OrtProvider> providers = EnumSet.noneOf(OrtProvider.class);

    for (String provider : providersArray) {
      providers.add(OrtProvider.mapFromName(provider));
    }

    return providers;
  }

  /**
   * Get a reference to the API struct.
   *
   * @param apiVersionNumber The API version to use.
   * @return A pointer to the API struct.
   */
  private static native long initialiseAPIBase(int apiVersionNumber);

  /**
   * Get a reference to the training API struct.
   *
   * @param apiHandle The ORT API struct pointer.
   * @param apiVersionNumber The API version to use.
   * @return A pointer to the training API struct.
   */
  private static native long initialiseTrainingAPIBase(long apiHandle, int apiVersionNumber);

  /**
   * Gets the array of available providers.
   *
   * @param ortApiHandle The API handle
   * @return The array of providers
   */
  private static native String[] getAvailableProviders(long ortApiHandle);

  /**
   * Gets the version string from the native library.
   *
   * @return The version string.
   */
  private static native String initialiseVersion();
}
