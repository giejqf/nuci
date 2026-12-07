# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=ledtrig-usbport
NUCI_APP_TITLE:=NuCI app: USB-port LEDs
NUCI_APP_DEPENDS:=+kmod-usb-ledtrig-usbport
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/prerm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ]; then
 /etc/init.d/nuci-usb-leds stop >/dev/null 2>&1 || true
 /usr/libexec/nuci/usb-leds forget || exit 1
fi
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
