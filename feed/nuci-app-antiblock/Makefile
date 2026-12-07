# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: AntiBlock (apps/nuci-app-antiblock).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=antiblock
NUCI_APP_TITLE:=NuCI app: AntiBlock
NUCI_APP_DEPENDS:=+antiblock
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

# The adapter is stopped by default_prerm; restore only the former stock boot flag.
define Package/$(PKG_NAME)/prerm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ -f /etc/antiblock/.nuci-stock-enabled ]; then
	if [ "$$(cat /etc/antiblock/.nuci-stock-enabled)" = 1 ]; then
		/etc/init.d/antiblock enable
	else
		/etc/init.d/antiblock disable
	fi
	rm -f /etc/antiblock/.nuci-stock-enabled
fi
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
