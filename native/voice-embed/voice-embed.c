/* voice-embed: speaker embeddings of time ranges in one WAV file, with the C API of the sherpa-onnx release that
   scripts/fetch-diarize.mjs downloads (same model file as speaker diarization). The app runs it as a child process
   (electron/voice-embed.ts), like sherpa-onnx-offline-speaker-diarization.

   voice-embed <model.onnx> <audio.wav> <threads>
     audio.wav  16 kHz, mono, 16-bit PCM
     stdin      one range per line: "<start> <end>" in seconds
     stdout     one line per range, in the same order: "<start> <end> <v0> <v1> ..."; a range that is too short or outside
                the file gives "<start> <end>" with no values
   The vectors go to stdout only. stderr has error text and never a value of a vector. */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "sherpa-onnx/c-api/c-api.h"

#define RATE 16000
/* A line longer than this is not a range */
#define LINE 256

static uint32_t u32(const unsigned char *b) { return (uint32_t)b[0] | (uint32_t)b[1] << 8 | (uint32_t)b[2] << 16 | (uint32_t)b[3] << 24; }
static uint32_t u16(const unsigned char *b) { return (uint32_t)b[0] | (uint32_t)b[1] << 8; }

/* Find the data chunk. Returns 0 and sets offset and sample count, or prints why the file cannot be used. */
static int open_wav(FILE *f, long *offset, long *samples) {
  unsigned char h[16];
  int ok = 0;
  if (fread(h, 1, 12, f) != 12 || memcmp(h, "RIFF", 4) || memcmp(h + 8, "WAVE", 4)) { fprintf(stderr, "not a WAV file\n"); return 1; }
  while (fread(h, 1, 8, f) == 8) {
    uint32_t size = u32(h + 4);
    if (!memcmp(h, "fmt ", 4) && size >= 16) {
      unsigned char m[16];
      if (fread(m, 1, 16, f) != 16) break;
      ok = u16(m) == 1 && u16(m + 2) == 1 && u32(m + 4) == RATE && u16(m + 14) == 16;
      if (!ok) { fprintf(stderr, "WAV must be 16 kHz, mono, 16-bit PCM\n"); return 1; }
      if (fseek(f, (long)(size - 16 + (size & 1)), SEEK_CUR)) break;
    } else if (!memcmp(h, "data", 4)) {
      long at = ftell(f), end;
      if (!ok || fseek(f, 0, SEEK_END)) break;
      end = ftell(f);
      *offset = at;
      *samples = ((long)size < end - at ? (long)size : end - at) / 2;
      return 0;
    } else if (fseek(f, (long)(size + (size & 1)), SEEK_CUR)) break;
  }
  fprintf(stderr, "WAV has no usable fmt and data chunks\n");
  return 1;
}

int main(int argc, char **argv) {
  if (argc != 4) { fprintf(stderr, "usage: voice-embed <model.onnx> <audio.wav> <threads>\n"); return 2; }

  FILE *f = fopen(argv[2], "rb");
  long offset = 0, total = 0;
  if (!f) { fprintf(stderr, "cannot open the WAV file\n"); return 1; }
  if (open_wav(f, &offset, &total)) { fclose(f); return 1; }

  SherpaOnnxSpeakerEmbeddingExtractorConfig config;
  memset(&config, 0, sizeof(config));
  config.model = argv[1];
  config.num_threads = atoi(argv[3]) > 0 ? atoi(argv[3]) : 1;
  config.provider = "cpu";
  const SherpaOnnxSpeakerEmbeddingExtractor *ex = SherpaOnnxCreateSpeakerEmbeddingExtractor(&config);
  if (!ex) { fprintf(stderr, "cannot load the speaker embedding model\n"); fclose(f); return 1; }
  int32_t dim = SherpaOnnxSpeakerEmbeddingExtractorDim(ex);

  char line[LINE];
  int rc = 0;
  while (!rc && fgets(line, sizeof(line), stdin)) {
    double start, end;
    if (sscanf(line, "%lf %lf", &start, &end) != 2) continue;
    printf("%.3f %.3f", start, end);
    double from = floor(start * RATE), to = floor(end * RATE);
    if (from < 0) from = 0;
    if (to > total) to = total;
    if (to > from) {
      size_t n = (size_t)(to - from);
      int16_t *pcm = malloc(n * sizeof(int16_t));
      float *x = malloc(n * sizeof(float));
      if (!pcm || !x) { fprintf(stderr, "out of memory\n"); rc = 1; }
      else if (fseek(f, offset + (long)from * 2, SEEK_SET) || fread(pcm, 2, n, f) != n) { fprintf(stderr, "cannot read the WAV file\n"); rc = 1; }
      else {
        for (size_t i = 0; i < n; i++) x[i] = pcm[i] / 32768.0f;
        const SherpaOnnxOnlineStream *s = SherpaOnnxSpeakerEmbeddingExtractorCreateStream(ex);
        SherpaOnnxOnlineStreamAcceptWaveform(s, RATE, x, (int32_t)n);
        SherpaOnnxOnlineStreamInputFinished(s);
        if (SherpaOnnxSpeakerEmbeddingExtractorIsReady(ex, s)) {
          const float *v = SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding(ex, s);
          for (int32_t i = 0; v && i < dim; i++) printf(" %.6g", v[i]);
          if (v) SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding(v);
        }
        SherpaOnnxDestroyOnlineStream(s);
      }
      free(pcm);
      free(x);
    }
    printf("\n");
  }

  SherpaOnnxDestroySpeakerEmbeddingExtractor(ex);
  fclose(f);
  return rc || fflush(stdout) ? 1 : 0;
}
