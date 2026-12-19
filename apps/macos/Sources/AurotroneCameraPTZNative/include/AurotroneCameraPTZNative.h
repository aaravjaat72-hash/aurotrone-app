#ifndef AUROTRONE_CAMERA_PTZ_NATIVE_H
#define AUROTRONE_CAMERA_PTZ_NATIVE_H

#include <stddef.h>
#include <stdint.h>

typedef struct AurotroneUVCController AurotroneUVCController;

int aurotrone_uvc_parse_camera_terminal_descriptor(
    const uint8_t *descriptor,
    size_t descriptor_length,
    uint8_t *terminal_id_out,
    uint32_t *controls_out
);

int aurotrone_uvc_open(
    uint32_t location_id,
    uint16_t vendor_id,
    uint16_t product_id,
    AurotroneUVCController **controller_out,
    uint32_t *controls_out,
    char **error_out
);

int aurotrone_uvc_control(
    AurotroneUVCController *controller,
    uint8_t selector,
    uint8_t request,
    void *data,
    uint16_t length,
    char **error_out
);

void aurotrone_uvc_close(AurotroneUVCController *controller);

#endif
